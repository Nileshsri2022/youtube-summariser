# Multi-Section AI Notes — Design Spec

**Date:** 2026-06-07
**Project:** youtube_summarizer
**Status:** Approved

## Overview

Replace the current single-blob markdown summary with 5 distinct summary section types (like NoteGPT), stored in the database and rendered as sub-tabs in the right panel.

## Architecture

### Data Flow

```
User submits URL → route.ts POST handler
  → Fetch transcript
  → buildMultiSectionPrompt(transcript, videoId, languageName)
  → callWithFallback (LLM, maxTokens: 10000)
  → parseMultiSectionResponse → 5 GeneratedSection objects
  → prisma.summary.create (with sections relation)
  → Stream response to client
  → page.tsx → SummaryTabs → SectionRenderer per active tab
  → Fallback to legacy parseSummaryContent if no sections (old summaries)
```

### Backend — Database

New `SummarySection` model in `schema.prisma`:

```prisma
model SummarySection {
  id        String   @id @default(cuid())
  summaryId String
  type      String   // "smart_summary" | "summary" | "ai_note" | "chapter_summary" | "detail"
  title     String
  content   Json     // JSON for structured types, plain text string for ai_note/chapter_summary
  order     Int
  createdAt DateTime @default(now())

  summary Summary @relation(fields: [summaryId], references: [id], onDelete: Cascade)
  @@index([summaryId, type])
  @@index([summaryId, order])
}
```

**Why `String` not enum:** avoids schema migrations when adding new section types later (quiz, mind_map, flashcards, etc.).

**Why `@@index` not `@@unique`:** allows multiple sections of the same type (e.g., multiple chapter summaries) for future features.

**Why `Json` not `String`:** Prisma/SQLite supports `Json` — stores as text under the hood but provides typed access (`section.content.overview`) without manual `JSON.parse()` calls.

Existing `Summary.content` field remains unchanged — serves as raw backup and backward compat for old summaries.

Add `rawResponse` field to `Summary` for debugging:

```prisma
model Summary {
  // ... existing fields
  rawResponse String?  // Raw LLM JSON output for debugging section issues
}
```

### Backend — API Route (`app/api/summarize/route.ts`)

1. **New import**: `buildMultiSectionPrompt`, `parseMultiSectionResponse` from `lib/multiSectionPrompt`
2. **`generateChapterBasedSummary()`**: Replace `buildChapterBasedPrompt()` with `buildMultiSectionPrompt()`, increase `maxTokens` from `6144` to `10000`
3. **Database save**: Add `sections: { create: [...] }` to `prisma.summary.create()`
4. **Cache hit path**: Include `sections` in the `include`
5. **`SummaryResult` interface**: Add `sections` array

### Backend — New File: `lib/multiSectionPrompt.ts`

Exports:
- `buildMultiSectionPrompt(transcript, videoId, languageName)` → string prompt
- `parseMultiSectionResponse(response)` → `{ title, sections: GeneratedSection[], rawResponse }`

**LLM JSON output schema** (5 keys):

| Key | Value Type | Stored As (Prisma Json) | Content |
|-----|-----------|--------------------------|---------|
| `smart_summary` | object | JSON | `{ overview, key_topics[], tools[], recommendations[] }` |
| `summary` | object | JSON | `{ overview, highlights[], key_insights[] }` |
| `ai_note` | string | string (JSON scalar) | Chronological prose with inline `[HH:MM:SS]` timestamps |
| `chapter_summary` | string | string (JSON scalar) | `###` heading outline with timestamps and bullet lists |
| `detail` | object | JSON | `{ core_points[], key_conclusions[], important_details[] }` |

**Token budget in prompt** to prevent truncation:
```
smart_summary: max 400 words
summary: max 500 words
ai_note: max 1200 words
chapter_summary: max 1200 words
detail: max 800 words
```

**Fallback**: If JSON parsing fails, treat the entire response as a single `ai_note` section.

### Backend — New File: `lib/sectionParser.ts`

Utility to parse bullet items with timestamp ranges into structured data:

```ts
interface BulletItem {
  timeRange: string      // "[00:00:01 ~ 00:04:50]"
  title: string          // Bold text
  description: string    // Remaining text
  youtubeUrl?: string    // Generated from timeRange + videoId
}
```

### Frontend — Component Tree

```
page.tsx
  └── SummaryTabs (orchestrator)
       ├── Primary tab bar: "AI Notes" | "AI Chat"
       ├── Sub-tab bar: Smart Summary | Summary | AI Note | Chapter Summary | Detail
       └── SectionRenderer (per active sub-tab)
            ├── smart_summary → structured cards (overview, topics, tools, recommendations)
            ├── summary → overview card + highlights list + insights cards
            ├── ai_note → prose with clickable timestamps
            ├── chapter_summary → CollapsibleChapter per heading
            └── detail → accordion sub-panels (core_points, conclusions, important_details)

SectionCard: card with left border accent, hover effect, clickable timestamp badge
```

### Frontend — New Files

1. **`components/summary-tabs.tsx`** — Tab orchestrator, handles legacy fallback
2. **`components/section-renderer.tsx`** — Section-type-aware rendering
3. **`components/section-card.tsx`** — Styled card for bullet items
4. **`lib/sectionParser.ts`** — Parse utility (shared with backend)

### Frontend — page.tsx Changes

- Update `SummaryData` to include `sections`
- Replace right-column summary block with `<SummaryTabs>`
- Remove `showFullSummary` state and toggle button
- Keep `parsedSummary` memo for legacy fallback

### SECTION_ORDER Constant

Shared ordering constant to avoid magic numbers:

```ts
export const SECTION_ORDER: Record<string, number> = {
  smart_summary: 0,
  summary: 1,
  ai_note: 2,
  chapter_summary: 3,
  detail: 4,
};
```

## Files Changed

| Phase | File | Action |
|-------|------|--------|
| 1 | `prisma/schema.prisma` | MODIFY: add `SectionType` enum + `SummarySection` model |
| 1 | (migration) | RUN: `npx prisma db push` |
| 2 | `lib/multiSectionPrompt.ts` | NEW: prompt builder + JSON parser |
| 3 | `app/api/summarize/route.ts` | MODIFY: switch prompt, save sections, update interface |
| 4 | `components/summary-tabs.tsx` | NEW: tab orchestrator |
| 4 | `components/section-renderer.tsx` | NEW: type-aware renderer |
| 4 | `components/section-card.tsx` | NEW: styled card |
| 4 | `lib/sectionParser.ts` | NEW: parse utility |
| 5 | `app/summary/[videoUrl]/page.tsx` | MODIFY: wire SummaryTabs, update interface |

## Key Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Single vs multi LLM call | **Single call** (10000 tokens) | Cheaper, faster, instant tab switching |
| Backward compat | **Legacy fallback** | Old summaries render via existing parseSummaryContent() |
| Section type field | **String** | Future-proof — no migration needed for new types |
| Section count | **5 tabs** | Smart Summary, Summary, AI Note, Chapter Summary, Detail |

## Edge Cases & Error Handling

- **JSON parse failure**: Fallback to single `ai_note` section with raw text
- **Old summaries**: Render legacy view through existing `parseSummaryContent()` (no sections → no sub-tabs)
- **Empty sections**: Graceful empty state per section type
- **Model truncation**: If output is cut off, `parseMultiSectionResponse` handles partial JSON gracefully
