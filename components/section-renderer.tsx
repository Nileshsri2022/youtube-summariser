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

  const chapters: Array<{ title: string; timestamp?: string; link?: string; content: string }> = [];
  const chapterRegex = /###\s+(.+?)(?:\s*\[\(?([\d:]+)\)?\]?\s*(?:\(([^)]+)\))?)?\n([\s\S]*?)(?=###|$)/g;
  let match;

  while ((match = chapterRegex.exec(content)) !== null) {
    chapters.push({
      title: match[1].trim().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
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

function renderInlineTimestamps(text: string, videoId: string): React.ReactNode {
  const timestampRegex = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match;

  while ((match = timestampRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const timeStr = match[1];
    const timeParts = timeStr.split(":").map(Number);
    let seconds = 0;
    if (timeParts.length === 3) {
      const [h, m, s] = timeParts;
      seconds = h * 3600 + m * 60 + s;
    } else {
      const [m, s] = timeParts;
      seconds = m * 60 + s;
    }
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
