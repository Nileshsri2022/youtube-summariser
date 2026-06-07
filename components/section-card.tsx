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
