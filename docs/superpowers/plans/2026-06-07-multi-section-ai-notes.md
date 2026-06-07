# Multi-Section AI Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-blob markdown summary with 5 distinct summary tabs (Smart Summary, Summary, AI Note, Chapter Summary, Detail) stored as structured `SummarySection` records.

**Architecture:** Single LLM call (10000 tokens) produces JSON with 5 section keys → parsed into `SummarySection` records → rendered as sub-tabs in the right panel. Old summaries fall back to legacy `parseSummaryContent()` rendering.

**Tech Stack:** Next.js, Prisma/SQLite, framer-motion, lucide-react, react-markdown

---

## File Structure

### New Files
| File | Responsibility |
|------|---------------|
| `lib/sectionTypes.ts` | Shared types, constants, SECTION_ORDER |
| `lib/multiSectionPrompt.ts` | Prompt builder + `parseMultiSectionResponse()` |
| `lib/sectionParser.ts` | Parse `[START ~ END]` bullet items into structured data |
| `components/section-card.tsx` | Reusable card with left border accent, timestamp badge |
| `components/section-renderer.tsx` | Type-aware content renderer for each section |
| `components/summary-tabs.tsx` | Tab orchestrator with sub-tab navigation |

### Modified Files
| File | Change |
|------|--------|
| `prisma/schema.prisma` | Add `SummarySection` model, `rawResponse` on `Summary` |
| `app/api/summarize/route.ts` | Switch to multi-section prompt, save sections, update response |
| `app/summary/[videoUrl]/page.tsx` | Wire `SummaryTabs`, update `SummaryData` interface, remove toggle |

---

### Task 1: Database Schema — SummarySection Model & rawResponse

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: Add SummarySection model and rawResponse**

Add after the existing `TranscriptSegment` model (line 205):

```prisma
model SummarySection {
  id        String   @id @default(cuid())
  summaryId String
  type      String   // "smart_summary" | "summary" | "ai_note" | "chapter_summary" | "detail"
  title     String
  content   Json     // JSON for structured types, string scalar for ai_note/chapter_summary
  order     Int      // 0-4
  createdAt DateTime @default(now())

  summary Summary @relation(fields: [summaryId], references: [id], onDelete: Cascade)
  @@index([summaryId, type])
  @@index([summaryId, order])
}
```

Add `rawResponse` field to the existing `Summary` model after `hasTimestamps` (line 118):

```prisma
model Summary {
  id            String   @id @default(cuid())
  videoId       String
  userId        String
  title         String
  content       String
  transcript    String
  hasTimestamps Boolean  @default(false)
  rawResponse   String?  // Raw LLM JSON output for debugging section issues
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  user               User                @relation(fields: [userId], references: [id], onDelete: Cascade)
  topics             Topic[]
  topicEdits         UserTopicEdit[]
  transcriptSegments TranscriptSegment[]
  sections           SummarySection[]    // NEW relation

  @@unique([videoId, userId])
  @@index([userId])
}
```

- [ ] **Step 2: Run migration**

```bash
cd /d/vscode_programs/youtube_summarizer && npx prisma db push
```

Expected: `Your database is now in sync with your Prisma schema.`

- [ ] **Step 3: Commit**

```bash
git add prisma/schema.prisma
git commit -m "feat: add SummarySection model and rawResponse to Summary
```

---

### Task 2: Shared Types & Constants

**Files:**
- Create: `lib/sectionTypes.ts`

- [ ] **Step 1: Create sectionTypes.ts**

```ts
export const SECTION_TYPES = [
  "smart_summary",
  "summary",
  "ai_note",
  "chapter_summary",
  "detail",
] as const;

export type SectionType = (typeof SECTION_TYPES)[number];

export const SECTION_ORDER: Record<string, number> = {
  smart_summary: 0,
  summary: 1,
  ai_note: 2,
  chapter_summary: 3,
  detail: 4,
};

export const SECTION_TITLES: Record<string, string> = {
  smart_summary: "Smart Summary",
  summary: "Summary",
  ai_note: "AI Note",
  chapter_summary: "Chapter Summary",
  detail: "Detail",
};

export interface GeneratedSection {
  type: SectionType;
  title: string;
  content: unknown; // Prisma Json type — object or string
  order: number;
}

export interface MultiSectionResult {
  title: string;
  sections: GeneratedSection[];
  rawResponse: string;
}
```

- [ ] **Step 2: Commit**

```bash
git add lib/sectionTypes.ts
git commit -m "feat: add shared section types and constants"
```

---

### Task 3: Multi-Section LLM Prompt Builder & Parser

**Files:**
- Create: `lib/multiSectionPrompt.ts`

- [ ] **Step 1: Create multiSectionPrompt.ts**

```ts
import {
  type SectionType,
  type GeneratedSection,
  type MultiSectionResult,
  SECTION_ORDER,
  SECTION_TITLES,
} from "./sectionTypes";

export function buildMultiSectionPrompt(
  transcript: string,
  videoId: string,
  languageName: string
): string {
  return `Analyze this video transcript and generate 5 different summary formats.

**IMPORTANT: Write all content in ${languageName}.**

**Output as valid JSON only** (no markdown wrappers, no extra text) with this structure:
{
  "title": "Descriptive video title",
  "smart_summary": {
    "overview": "A comprehensive overview of the video...",
    "key_topics": ["Topic 1 description...", "Topic 2 description..."],
    "tools": [
      { "name": "ToolName", "purpose": "Purpose description...", "features": "Key features..." }
    ],
    "recommendations": ["Recommendation 1...", "Recommendation 2..."]
  },
  "summary": {
    "overview": "A concise summary...",
    "highlights": [
      "[00:01:00] 🔍 Short point text with emoji",
      "[00:05:00] 🗂️ Another highlight point"
    ],
    "key_insights": [
      "[00:01:00] 🧠 **Concept title** Deep-dive explanation..."
    ]
  },
  "ai_note": "Chronological timestamped prose notes with inline [HH:MM:SS] timestamps...",
  "chapter_summary": "### Chapter 1: Title [(00:00)](https://youtube.com/watch?v=${videoId}&t=0s)\\nBullet points...\\n\\n### Chapter 2: Title...",
  "detail": {
    "core_points": [
      "[00:00:01 ~ 00:04:50] **Topic title** Detailed bullet description..."
    ],
    "key_conclusions": [
      "[00:00:01 ~ 00:10:35] **Takeaway title** Takeaway details..."
    ],
    "important_details": [
      "[00:03:53 ~ 00:06:38] **Fact title** Fact details..."
    ]
  }
}

**Section Specifications:**

1. **smart_summary** (max 400 words):
   - overview: 1-2 paragraph overview.
   - key_topics: 4-6 topics with definitions.
   - tools: List of tools mentioned with name, purpose, and features (empty array if none).
   - recommendations: 3-5 action items or recommendations.

2. **summary** (max 500 words):
   - overview: Brief summary paragraph.
   - highlights: 6-8 brief list items, each starting with [MM:SS] timestamp, an emoji, and a key point.
   - key_insights: 6-8 detailed insights with timestamps, emojis, bold titles, and 2-3 sentence explanations.

3. **ai_note** (max 1200 words):
   - Chronological flowing prose paragraphs with inline [HH:MM:SS] timestamps.
   - Full narrative, not bullet points.

4. **chapter_summary** (max 1200 words):
   - Deep chapter breakdown using ### headings with timestamps and bullet lists.
   - Format: ### Chapter N: Title [(MM:SS)](link) followed by detailed bullet points.

5. **detail** (max 800 words):
   - core_points: 8-10 main topic points. Format: [START ~ END] **Title** Description.
   - key_conclusions: 6-8 takeaways. Same format.
   - important_details: 8-10 specific facts/data. Same format.

**Transcript:**
${transcript.slice(0, 25000)}${transcript.length > 25000 ? "\n\n[Transcript truncated...]" : ""}

Remember: Output ONLY valid JSON. No markdown code fences, no explanation.`;
}

export function parseMultiSectionResponse(response: string): MultiSectionResult {
  let jsonStr = response.trim();

  // Strip markdown code fences if present
  jsonStr = jsonStr.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  // Try to extract JSON from a response that has text before/after
  const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    jsonStr = jsonMatch[0];
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    // Fallback: treat entire response as ai_note content
    return {
      title: "",
      sections: [
        {
          type: "ai_note" as SectionType,
          title: SECTION_TITLES.ai_note,
          content: response,
          order: SECTION_ORDER.ai_note,
        },
      ],
      rawResponse: response,
    };
  }

  const title = typeof parsed.title === "string" ? parsed.title : "";
  const sections: GeneratedSection[] = [];

  for (const sectionType of SECTION_TYPES) {
    const value = parsed[sectionType];
    if (value === undefined) continue;

    switch (sectionType) {
      case "ai_note":
      case "chapter_summary":
        sections.push({
          type: sectionType,
          title: SECTION_TITLES[sectionType],
          content: typeof value === "string" ? value : JSON.stringify(value),
          order: SECTION_ORDER[sectionType],
        });
        break;
      default:
        sections.push({
          type: sectionType,
          title: SECTION_TITLES[sectionType],
          content: value, // stored as Prisma Json object
          order: SECTION_ORDER[sectionType],
        });
        break;
    }
  }

  return {
    title,
    sections: sections.sort((a, b) => a.order - b.order),
    rawResponse: response,
  };
}
```

- [ ] **Step 2: Commit**

```bash
git add lib/multiSectionPrompt.ts
git commit -m "feat: add multi-section prompt builder and JSON response parser"
```

---

### Task 4: Section Parser Utility

**Files:**
- Create: `lib/sectionParser.ts`

- [ ] **Step 1: Create sectionParser.ts**

```ts
export interface BulletItem {
  timeRange: string;
  title: string;
  description: string;
  youtubeUrl?: string;
}

/**
 * Parse an array of bullet-point strings into structured BulletItem objects.
 * Expected input format: "[START ~ END] **Title** Description"
 */
export function parseBulletItems(
  items: string[],
  videoId: string
): BulletItem[] {
  return items.map((item) => {
    const trimmed = item.trim();

    // Match: [00:00:01 ~ 00:04:50] **Title** Description
    // Or: [00:00 ~ 04:50] **Title** Description
    const pattern = /^\[([\d:]+)\s*~\s*([\d:]+)\]\s*\*\*(.+?)\*\*\s*(.*)$/;
    const match = trimmed.match(pattern);

    if (match) {
      const startTime = match[1];
      const endTime = match[2];
      const title = match[3].trim();
      const description = match[4].trim();
      const timeRange = `[${startTime} ~ ${endTime}]`;

      return {
        timeRange,
        title,
        description,
        youtubeUrl: buildYoutubeUrl(videoId, startTime),
      };
    }

    // Fallback: try to find any bold text as title
    const boldMatch = trimmed.match(/\*\*(.+?)\*\*(.*)/);
    if (boldMatch) {
      return {
        timeRange: "",
        title: boldMatch[1].trim(),
        description: boldMatch[2].trim(),
      };
    }

    return {
      timeRange: "",
      title: trimmed,
      description: "",
    };
  });
}

/**
 * Parse "HH:MM:SS" or "MM:SS" to seconds for YouTube timestamp links
 */
function timeToSeconds(time: string): number {
  const parts = time.split(":").map(Number);
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

function buildYoutubeUrl(videoId: string, time: string): string {
  const seconds = timeToSeconds(time);
  return `https://www.youtube.com/watch?v=${videoId}&t=${seconds}s`;
}
```

- [ ] **Step 2: Commit**

```bash
git add lib/sectionParser.ts
git commit -m "feat: add section bullet-item parser utility"
```

---

### Task 5: API Route Changes

**Files:**
- Modify: `app/api/summarize/route.ts`

- [ ] **Step 1: Add imports (top of file, after existing imports)**

```ts
import { buildMultiSectionPrompt, parseMultiSectionResponse } from "@/lib/multiSectionPrompt";
```

- [ ] **Step 2: Add sections to SummaryResult interface (around line 49)**

```ts
interface SummaryResult {
  id: string;
  videoId: string;
  title: string;
  content: string;
  hasTimestamps: boolean;
  topics: Array<{
    id: string;
    title: string;
    startMs: number;
    endMs: number;
    order: number;
  }>;
  transcriptSegments: Array<{
    id: string;
    text: string;
    offset: number;
    duration: number;
    order: number;
  }>;
  sections: Array<{
    id: string;
    type: string;
    title: string;
    content: unknown;
    order: number;
  }>;
  modelUsed: ModelId;
  source: "cache" | "generated";
}
```

- [ ] **Step 3: Update cache hit path (around line 161) to include sections and rawResponse**

Change the `include` block:
```ts
include: {
  topics: {
    orderBy: { order: "asc" },
  },
  transcriptSegments: {
    orderBy: { order: "asc" },
  },
  sections: {
    orderBy: { order: "asc" },
  },
},
```

Add `sections` and `rawResponse` to the cache response (around line 179):
```ts
if (existingSummary) {
  await writeProgress({
    type: "complete",
    summary: {
      id: existingSummary.id,
      videoId: existingSummary.videoId,
      title: existingSummary.title,
      content: existingSummary.content,
      hasTimestamps: existingSummary.hasTimestamps,
      topics: existingSummary.topics.map((t) => ({
        id: t.id,
        title: t.title,
        startMs: t.startMs,
        endMs: t.endMs,
        order: t.order,
      })),
      transcriptSegments: existingSummary.transcriptSegments.map((s) => ({
        id: s.id,
        text: s.text,
        offset: s.offset,
        duration: s.duration,
        order: s.order,
      })),
      sections: existingSummary.sections.map((s) => ({
        id: s.id,
        type: s.type,
        title: s.title,
        content: s.content,
        order: s.order,
      })),
      modelUsed: "glm-4.7",
      source: "cache",
    },
    status: "completed",
  });
  await writer.close();
  return;
}
```

- [ ] **Step 4: Update generateChapterBasedSummary() (function at line 467)**

Replace the entire function body:

```ts
async function generateChapterBasedSummary(
  chunks: TranscriptChunk[],
  detailLevel: number,
  language: OutputLanguage,
  videoId: string,
  userId: string
): Promise<{ summary: string; modelUsed: ModelId; tokensUsed?: number }> {
  const languageName = LANGUAGE_NAMES[language] || "English";

  const fullTranscript = chunks
    .map((chunk) => {
      if (chunk.startMs !== undefined && chunk.endMs !== undefined) {
        return `[${formatTime(chunk.startMs)} - ${formatTime(chunk.endMs)}]\n${chunk.text}`;
      }
      return chunk.text;
    })
    .join("\n\n");

  const systemPrompt = `You are an expert video content analyst creating comprehensive, multi-format summaries. Your summaries should allow someone to fully understand the video's content without watching it.`;

  const userPrompt = buildMultiSectionPrompt(
    fullTranscript,
    videoId,
    languageName
  );

  const result = await callWithFallback(userPrompt, {
    systemPrompt,
    maxTokens: 10000,
    temperature: 0.7,
    userId,
  });

  const parsed = parseMultiSectionResponse(result.response);

  // Store parsed sections for the caller to use
  // The `summary` return value is the raw JSON for backward compat
  return {
    summary: result.response,
    modelUsed: result.modelUsed,
    tokensUsed: result.tokensUsed,
    // Attach parsed data to the return for the caller
    _parsedSections: parsed,
    _rawResponse: result.response,
  } as any;
}
```

Update the return type annotation:
```ts
async function generateChapterBasedSummary(
  chunks: TranscriptChunk[],
  detailLevel: number,
  language: OutputLanguage,
  videoId: string,
  userId: string
): Promise<{ summary: string; modelUsed: ModelId; tokensUsed?: number; _parsedSections: MultiSectionResult; _rawResponse: string }> {
```

- [ ] **Step 5: Update the save-to-database block (line 308)**

Replace the `prisma.summary.create` call:

```ts
const savedSummary = await prisma.summary.create({
  data: {
    videoId,
    userId,
    title,
    content: summary,
    rawResponse: _rawResponse,
    transcript: transcriptText,
    hasTimestamps,
    topics: {
      create: topics.map((topic) => ({
        title: topic.title,
        startMs: topic.startMs,
        endMs: topic.endMs,
        order: topic.order,
      })),
    },
    transcriptSegments: {
      create: transcriptSegmentsData,
    },
    sections: {
      create: _parsedSections.sections.map((s) => ({
        type: s.type,
        title: s.title,
        content: s.content,
        order: s.order,
      })),
    },
  },
  include: {
    topics: {
      orderBy: { order: "asc" },
    },
    transcriptSegments: {
      orderBy: { order: "asc" },
    },
    sections: {
      orderBy: { order: "asc" },
    },
  },
});
```

You'll need to destructure the response at line 252:
```ts
const { summary, modelUsed, tokensUsed, _parsedSections, _rawResponse } = await generateChapterBasedSummary(
  chunks,
  detailLevel,
  language as OutputLanguage,
  videoId,
  userId
);
```

- [ ] **Step 6: Add sections to the complete response (around line 362)**

```ts
await writeProgress({
  type: "complete",
  summary: {
    id: savedSummary.id,
    videoId: savedSummary.videoId,
    title: savedSummary.title,
    content: savedSummary.content,
    hasTimestamps: savedSummary.hasTimestamps,
    topics: savedSummary.topics.map((t) => ({
      id: t.id,
      title: t.title,
      startMs: t.startMs,
      endMs: t.endMs,
      order: t.order,
    })),
    transcriptSegments: savedSummary.transcriptSegments.map((s) => ({
      id: s.id,
      text: s.text,
      offset: s.offset,
      duration: s.duration,
      order: s.order,
    })),
    sections: savedSummary.sections.map((s) => ({
      id: s.id,
      type: s.type,
      title: s.title,
      content: s.content,
      order: s.order,
    })),
    modelUsed,
    source: "generated",
  },
  status: "completed",
});
```

- [ ] **Step 7: Commit**

```bash
git add app/api/summarize/route.ts
git commit -m "feat: switch to multi-section prompt and save sections to DB"
```

---

### Task 6: Section Card Component

**Files:**
- Create: `components/section-card.tsx`

- [ ] **Step 1: Create section-card.tsx**

```tsx
"use client"

import { motion } from "framer-motion"
import { ExternalLink } from "lucide-react"

interface SectionCardProps {
  timeRange?: string
  youtubeUrl?: string
  title: string
  description: string
  index: number
  accentColor?: string
}

export function SectionCard({
  timeRange,
  youtubeUrl,
  title,
  description,
  index,
  accentColor = "hsl(245, 70%, 65%)",
}: SectionCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03, duration: 0.2 }}
      className="group relative flex gap-3 p-3 rounded-lg border border-slate-100 bg-white hover:border-slate-200 hover:shadow-sm transition-all"
    >
      {/* Left border accent */}
      <div
        className="w-1 rounded-full flex-shrink-0 mt-1"
        style={{ backgroundColor: accentColor }}
      />

      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <h4 className="font-medium text-sm text-slate-800">{title}</h4>
          {youtubeUrl && (
            <a
              href={youtubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 p-1 text-slate-300 hover:text-indigo-500 transition-colors"
              aria-label="Jump to timestamp"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
        {description && (
          <p className="text-sm text-slate-500 mt-0.5 leading-relaxed">
            {description}
          </p>
        )}
      </div>

      {/* Timestamp badge */}
      {timeRange && (
        <div className="shrink-0">
          <span className="inline-block text-xs font-mono text-indigo-600 bg-indigo-50 px-2 py-1 rounded-md">
            {timeRange}
          </span>
        </div>
      )}
    </motion.div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add components/section-card.tsx
git commit -m "feat: add SectionCard component for bullet items"
```

---

### Task 7: Section Renderer

**Files:**
- Create: `components/section-renderer.tsx`

- [ ] **Step 1: Create section-renderer.tsx**

```tsx
"use client"

import ReactMarkdown from "react-markdown"
import { motion } from "framer-motion"
import { FileText, Star, Target, Lightbulb, Layers, ListChecks } from "lucide-react"
import type { SectionType } from "@/lib/sectionTypes"
import { CollapsibleChapter, getChapterColor } from "@/components/collapsible-chapter"
import { SectionCard } from "@/components/section-card"
import { parseBulletItems } from "@/lib/sectionParser"

interface SectionRendererProps {
  type: SectionType
  content: unknown
  videoId: string
}

export function SectionRenderer({ type, content, videoId }: SectionRendererProps) {
  switch (type) {
    case "smart_summary":
      return <SmartSummaryRenderer content={content as any} videoId={videoId} />
    case "summary":
      return <SummaryRenderer content={content as any} videoId={videoId} />
    case "ai_note":
      return <AiNoteRenderer content={content as string} videoId={videoId} />
    case "chapter_summary":
      return <ChapterSummaryRenderer content={content as string} videoId={videoId} />
    case "detail":
      return <DetailRenderer content={content as any} videoId={videoId} />
    default:
      return <div className="text-slate-400 text-sm">Unknown section type</div>
  }
}

function SmartSummaryRenderer({ content, videoId }: { content: any; videoId: string }) {
  return (
    <div className="space-y-5">
      {content.overview && (
        <SectionBlock icon={FileText} title="Overview">
          <p className="text-slate-600 leading-relaxed">{content.overview}</p>
        </SectionBlock>
      )}

      {content.key_topics?.length > 0 && (
        <SectionBlock icon={ListChecks} title="Key Topics">
          <ul className="space-y-2">
            {content.key_topics.map((topic: string, i: number) => (
              <li key={i} className="flex gap-2 text-sm text-slate-600">
                <span className="text-indigo-400 mt-1 flex-shrink-0">•</span>
                <span>{topic}</span>
              </li>
            ))}
          </ul>
        </SectionBlock>
      )}

      {content.tools?.length > 0 && (
        <SectionBlock icon={Target} title="Tools & Technologies">
          <div className="space-y-2">
            {content.tools.map((tool: any, i: number) => (
              <div key={i} className="p-3 bg-white rounded-lg border border-slate-100">
                <p className="font-medium text-sm text-slate-800">{tool.name}</p>
                {tool.purpose && <p className="text-xs text-slate-500 mt-0.5">{tool.purpose}</p>}
              </div>
            ))}
          </div>
        </SectionBlock>
      )}

      {content.recommendations?.length > 0 && (
        <SectionBlock icon={Star} title="Recommendations">
          <ul className="space-y-2">
            {content.recommendations.map((rec: string, i: number) => (
              <li key={i} className="flex gap-2 text-sm text-slate-600">
                <span className="text-amber-500 mt-1 flex-shrink-0">★</span>
                <span>{rec}</span>
              </li>
            ))}
          </ul>
        </SectionBlock>
      )}
    </div>
  )
}

function SummaryRenderer({ content, videoId }: { content: any; videoId: string }) {
  return (
    <div className="space-y-5">
      {content.overview && (
        <SectionBlock icon={FileText} title="Overview">
          <p className="text-slate-600 leading-relaxed">{content.overview}</p>
        </SectionBlock>
      )}

      {content.highlights?.length > 0 && (
        <SectionBlock icon={Lightbulb} title="Highlights">
          <ul className="space-y-2">
            {content.highlights.map((h: string, i: number) => (
              <li key={i} className="text-sm text-slate-600 leading-relaxed">
                {renderInlineTimestamps(h, videoId)}
              </li>
            ))}
          </ul>
        </SectionBlock>
      )}

      {content.key_insights?.length > 0 && (
        <SectionBlock icon={Star} title="Key Insights">
          <div className="space-y-3">
            {content.key_insights.map((insight: string, i: number) => (
              <div key={i} className="p-3 bg-white rounded-lg border border-slate-100">
                <div className="text-sm text-slate-600 leading-relaxed">
                  {renderInlineTimestamps(insight, videoId)}
                </div>
              </div>
            ))}
          </div>
        </SectionBlock>
      )}
    </div>
  )
}

function AiNoteRenderer({ content, videoId }: { content: string; videoId: string }) {
  if (!content) {
    return <EmptyState message="No AI Note available" />
  }

  return (
    <div className="prose prose-sm max-w-none">
      <ReactMarkdown
        components={{
          // Make timestamp links clickable
          a: ({ href, children }) => {
            if (href?.startsWith("time:")) {
              const seconds = href.replace("time:", "");
              const ytUrl = `https://www.youtube.com/watch?v=${videoId}&t=${seconds}s`;
              return (
                <a
                  href={ytUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-600 hover:text-indigo-700 font-medium"
                >
                  {children}
                </a>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:text-indigo-700">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

function ChapterSummaryRenderer({ content, videoId }: { content: string; videoId: string }) {
  if (!content) {
    return <EmptyState message="No Chapter Summary available" />
  }

  // Parse ### headings into collapsible chapters
  const chapters: Array<{ title: string; timestamp?: string; link?: string; content: string }> = [];
  const chapterRegex = /###\s+(.+?)(?:\s*\[\(?([\d:]+)\)?\]?\s*(?:\(([^)]+)\))?)?\n([\s\S]*?)(?=###|$)/g;
  let match;

  while ((match = chapterRegex.exec(content)) !== null) {
    chapters.push({
      title: match[1].trim().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"), // strip markdown links in title
      timestamp: match[2] || undefined,
      link: match[3] || undefined,
      content: match[4].trim(),
    });
  }

  if (chapters.length === 0) {
    return (
      <div className="prose prose-sm max-w-none">
        <ReactMarkdown>{content}</ReactMarkdown>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {chapters.map((chapter, index) => (
        <CollapsibleChapter
          key={index}
          title={chapter.title}
          timestamp={chapter.timestamp}
          youtubeLink={chapter.link}
          content={chapter.content}
          index={index}
          color={getChapterColor(index)}
          defaultExpanded={index === 0}
        />
      ))}
    </div>
  )
}

function DetailRenderer({ content, videoId }: { content: any; videoId: string }) {
  const hasCorePoints = content.core_points?.length > 0
  const hasConclusions = content.key_conclusions?.length > 0
  const hasDetails = content.important_details?.length > 0

  if (!hasCorePoints && !hasConclusions && !hasDetails) {
    return <EmptyState message="No Detail content available" />
  }

  return (
    <div className="space-y-5">
      {hasCorePoints && (
        <SectionBlock icon={ListChecks} title="Core Points">
          {parseBulletItems(content.core_points, videoId).map((item, i) => (
            <SectionCard
              key={i}
              timeRange={item.timeRange}
              youtubeUrl={item.youtubeUrl}
              title={item.title}
              description={item.description}
              index={i}
              accentColor="hsl(245, 70%, 65%)"
            />
          ))}
        </SectionBlock>
      )}

      {hasConclusions && (
        <SectionBlock icon={Star} title="Key Conclusions">
          {parseBulletItems(content.key_conclusions, videoId).map((item, i) => (
            <SectionCard
              key={i}
              timeRange={item.timeRange}
              youtubeUrl={item.youtubeUrl}
              title={item.title}
              description={item.description}
              index={i}
              accentColor="hsl(175, 60%, 50%)"
            />
          ))}
        </SectionBlock>
      )}

      {hasDetails && (
        <SectionBlock icon={Target} title="Important Details">
          {parseBulletItems(content.important_details, videoId).map((item, i) => (
            <SectionCard
              key={i}
              timeRange={item.timeRange}
              youtubeUrl={item.youtubeUrl}
              title={item.title}
              description={item.description}
              index={i}
              accentColor="hsl(280, 55%, 60%)"
            />
          ))}
        </SectionBlock>
      )}
    </div>
  )
}

// Helper: Section block with icon header
function SectionBlock({
  icon: Icon,
  title,
  children,
}: {
  icon: any
  title: string
  children: React.ReactNode
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-3"
    >
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4 text-indigo-500" />
        <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">
          {title}
        </h3>
      </div>
      <div className="space-y-2">{children}</div>
    </motion.div>
  )
}

// Helper: Render inline timestamps as clickable links
function renderInlineTimestamps(text: string, videoId: string): React.ReactNode {
  const timestampRegex = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match;

  while ((match = timestampRegex.exec(text)) !== null) {
    // Add text before this match
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const timeStr = match[1];
    const [m, s, h] = timeStr.split(":").map(Number);
    const seconds = h !== undefined ? h * 3600 + m * 60 + s : m * 60 + s;
    const ytUrl = `https://www.youtube.com/watch?v=${videoId}&t=${seconds}s`;

    parts.push(
      <a
        key={match.index}
        href={ytUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-indigo-600 hover:text-indigo-700 font-medium"
      >
        {match[0]}
      </a>
    );

    lastIndex = match.index + match[0].length;
  }

  // Add remaining text
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? <>{parts}</> : text;
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="text-center py-8 text-slate-400">
      <FileText className="w-10 h-10 mx-auto mb-2 opacity-40" />
      <p className="text-sm">{message}</p>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add components/section-renderer.tsx
git commit -m "feat: add section renderer with type-aware rendering"
```

---

### Task 8: Summary Tabs Orchestrator

**Files:**
- Create: `components/summary-tabs.tsx`

- [ ] **Step 1: Create summary-tabs.tsx**

```tsx
"use client"

import { useState, useMemo } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  FileText,
  ClipboardList,
  Layers,
  Target,
  Sparkles,
  MessageSquare,
} from "lucide-react"
import { SECTION_TYPES, SECTION_TITLES, type SectionType } from "@/lib/sectionTypes"
import { SectionRenderer } from "@/components/section-renderer"
import { parseSummaryContent, type ParsedSummary } from "@/components/collapsible-chapter"
import { cn } from "@/lib/utils"

interface SummarySection {
  id: string
  type: string
  title: string
  content: unknown
  order: number
}

interface SummaryTabsProps {
  sections: SummarySection[]
  parsedSummary: ParsedSummary | null
  videoId: string
  rawContent?: string
}

const SECTION_ICONS: Record<string, any> = {
  smart_summary: Sparkles,
  summary: FileText,
  ai_note: ClipboardList,
  chapter_summary: Layers,
  detail: Target,
};

const SUB_TABS = SECTION_TYPES.map((type) => ({
  type,
  label: SECTION_TITLES[type],
  icon: SECTION_ICONS[type],
}));

export function SummaryTabs({ sections, parsedSummary, videoId, rawContent }: SummaryTabsProps) {
  const [activeSubTab, setActiveSubTab] = useState<string>("summary");

  // Determine if we have new multi-section data or legacy
  const hasSections = sections.length > 0;

  // For legacy summaries, use parsedSummary
  const legacyContent = useMemo(() => {
    if (hasSections) return null;
    return parsedSummary;
  }, [hasSections, parsedSummary]);

  if (!hasSections && legacyContent) {
    return <LegacySummaryView parsedSummary={legacyContent} videoId={videoId} rawContent={rawContent} />;
  }

  const activeSection = sections.find((s) => s.type === activeSubTab);

  return (
    <div className="card-soft h-full flex flex-col">
      {/* Header with icon */}
      <div className="p-5 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-teal-400 flex items-center justify-center shadow-lg shadow-indigo-200">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="font-semibold text-slate-900">AI Notes</h2>
            <p className="text-xs text-slate-500">AI-generated insights</p>
          </div>
        </div>
      </div>

      {/* Sub-tab navigation */}
      <div className="border-b border-slate-100 overflow-x-auto">
        <div className="flex gap-1 px-4 py-2">
          {SUB_TABS.map(({ type, label, icon: Icon }) => (
            <button
              key={type}
              onClick={() => setActiveSubTab(type)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap",
                activeSubTab === type
                  ? "bg-indigo-50 text-indigo-700 shadow-sm"
                  : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Content area */}
      <div className="flex-1 p-5 overflow-y-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeSubTab}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.15 }}
          >
            {activeSection ? (
              <SectionRenderer
                type={activeSection.type as SectionType}
                content={activeSection.content}
                videoId={videoId}
              />
            ) : (
              <div className="text-center py-8 text-slate-400">
                <FileText className="w-10 h-10 mx-auto mb-2 opacity-40" />
                <p className="text-sm">Section not available</p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

// Legacy fallback — renders old-style parsed summary
function LegacySummaryView({
  parsedSummary,
  videoId,
  rawContent,
}: {
  parsedSummary: ParsedSummary
  videoId: string
  rawContent?: string
}) {
  // Mirrors the current page.tsx render for old summaries
  return (
    <div className="card-soft h-full">
      <div className="p-5 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-teal-400 flex items-center justify-center shadow-lg shadow-indigo-200">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="font-semibold text-slate-900">Summary</h2>
            <p className="text-xs text-slate-500">AI-generated insights</p>
          </div>
        </div>
      </div>
      <div className="p-5 overflow-y-auto">
        <LegacyContentRenderer parsedSummary={parsedSummary} />
      </div>
    </div>
  )
}

// Extracted legacy renderer to match current page.tsx output
import {
  CollapsibleChapter,
  getChapterColor,
} from "@/components/collapsible-chapter"
import ReactMarkdown from "react-markdown"
import { Star, ExternalLink } from "lucide-react"

function LegacyContentRenderer({ parsedSummary }: { parsedSummary: ParsedSummary }) {
  return (
    <div className="space-y-6">
      {parsedSummary.title && (
        <h1 className="text-xl font-bold text-slate-900">{parsedSummary.title}</h1>
      )}

      {parsedSummary.overview && (
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
          <p className="text-slate-600 leading-relaxed">{parsedSummary.overview}</p>
        </div>
      )}

      {parsedSummary.recommendedChapters.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">
              Recommended to Watch
            </h3>
          </div>
          <div className="space-y-2">
            {parsedSummary.recommendedChapters.map((rec, index) => (
              <div
                key={index}
                className="flex items-start gap-3 p-3 bg-amber-50/50 rounded-lg border border-amber-100"
              >
                <Star className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  {rec.link ? (
                    <a
                      href={rec.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-amber-700 hover:text-amber-800 inline-flex items-center gap-1"
                    >
                      {rec.name}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="font-medium text-amber-700">{rec.name}</span>
                  )}
                  {rec.reason && (
                    <p className="text-sm text-amber-600 mt-0.5">{rec.reason}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {parsedSummary.chapters.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-500" />
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide">
              Chapter Summaries
            </h3>
          </div>
          <div className="space-y-3">
            {parsedSummary.chapters.map((chapter, index) => (
              <CollapsibleChapter
                key={index}
                title={chapter.title}
                timestamp={chapter.timestamp}
                youtubeLink={chapter.link}
                content={chapter.content + (chapter.transition ? `\n\n*${chapter.transition}*` : "")}
                index={index}
                color={getChapterColor(index)}
                defaultExpanded={index === 0}
              />
            ))}
          </div>
        </div>
      )}

      {parsedSummary.conclusion && (
        <div className="p-4 bg-gradient-to-r from-indigo-50 to-teal-50 rounded-xl border border-indigo-100">
          <div className="flex items-center gap-2 mb-2">
            <FileText className="w-4 h-4 text-indigo-500" />
            <h3 className="text-sm font-semibold text-indigo-700 uppercase tracking-wide">
              Key Takeaways
            </h3>
          </div>
          <div className="prose prose-sm max-w-none">
            <ReactMarkdown>{parsedSummary.conclusion}</ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add components/summary-tabs.tsx
git commit -m "feat: add SummaryTabs orchestrator with sub-tab navigation"
```

---

### Task 9: Rewire page.tsx

**Files:**
- Modify: `app/summary/[videoUrl]/page.tsx`

- [ ] **Step 1: Replace imports — add SummaryTabs, remove old toggle imports**

Add `SummaryTabs` import (after the existing imports):
```tsx
import { SummaryTabs } from "@/components/summary-tabs"
```

- [ ] **Step 2: Add sections to SummaryData interface (around line 51)**

```tsx
interface SummarySection {
  id: string
  type: string
  title: string
  content: unknown
  order: number
}

interface SummaryData {
  // ... existing fields
  sections: SummarySection[]
}
```

- [ ] **Step 3: Remove `showFullSummary` state and toggle button**

Remove line 82:
```tsx
const [showFullSummary, setShowFullSummary] = useState(false)
```

Remove the toggle button block (around lines 245-255):
```tsx
{useStructuredView && (
  <Button
    variant="ghost"
    size="sm"
    onClick={() => setShowFullSummary(!showFullSummary)}
    ...
  >
    ...
  </Button>
)}
```

- [ ] **Step 4: Replace the right column (lines 431-568)**

Replace everything from `<div className="card-soft h-full">` to the closing `</motion.div>` of the right column with:

```tsx
<SummaryTabs
  sections={summary?.sections || []}
  parsedSummary={parsedSummary}
  videoId={videoId}
  rawContent={summary?.content}
/>
```

- [ ] **Step 5: Clean up unused imports**

Remove unused imports from page.tsx:
- `BookOpen` lucide icon (used by the removed toggle button)

- [ ] **Step 6: Commit**

```bash
git add app/summary/\[videoUrl\]/page.tsx
git commit -m "feat: wire SummaryTabs into summary page"
```

---

### Task 10: Build & Verify

- [ ] **Step 1: Run type check**

```bash
cd /d/vscode_programs/youtube_summarizer && npx tsc --noEmit
```

Expected: No type errors. If there are errors, fix them.

- [ ] **Step 2: Run build**

```bash
cd /d/vscode_programs/youtube_summarizer && npm run build
```

Expected: Build succeeds. Fix any issues.

- [ ] **Step 3: Commit any build fixes**

```bash
git add -A
git commit -m "fix: resolve type and build issues"
```

---
