"use client"

import { useState, useMemo } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  FileText,
  ClipboardList,
  Layers,
  Target,
  Sparkles,
} from "lucide-react"
import { SECTION_TYPES, SECTION_TITLES, type SectionType } from "@/lib/sectionTypes"
import { SectionRenderer } from "@/components/section-renderer"
import { parseSummaryContent, type ParsedSummary } from "@/components/collapsible-chapter"
import { cn } from "@/lib/utils"
import {
  CollapsibleChapter,
  getChapterColor,
} from "@/components/collapsible-chapter"
import ReactMarkdown from "react-markdown"
import { Star, ExternalLink } from "lucide-react"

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

  const hasSections = sections.length > 0;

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

function LegacySummaryView({
  parsedSummary,
  videoId,
  rawContent,
}: {
  parsedSummary: ParsedSummary
  videoId: string
  rawContent?: string
}) {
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
