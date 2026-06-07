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
  content: unknown; // Prisma Json type -- object or string
  order: number;
}

export interface MultiSectionResult {
  title: string;
  sections: GeneratedSection[];
  rawResponse: string;
}
