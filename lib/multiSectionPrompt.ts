import {
  type SectionType,
  type GeneratedSection,
  type MultiSectionResult,
  SECTION_TYPES,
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

  // Find the first { and last } to safely extract JSON object
  const firstBrace = jsonStr.indexOf("{");
  const lastBrace = jsonStr.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    jsonStr = jsonStr.slice(firstBrace, lastBrace + 1);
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
          content: value,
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
