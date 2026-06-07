import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { extractVideoId } from "@/lib/youtube";
import { fetchTranscript, TranscriptError } from "@/lib/transcript";
import { chunkTranscript, type TranscriptChunk } from "@/lib/chunking";
import { callWithFallback, getAvailableModels, type ModelId } from "@/lib/llmChain";
import { extractTopics, type ExtractedTopic } from "@/lib/topicExtraction";
import { logApiUsage } from "@/lib/usageLogger";
import { authenticateRequest } from "@/lib/apiAuth";
import { checkRateLimit } from "@/lib/rateLimit";
import { buildMultiSectionPrompt, parseMultiSectionResponse } from "@/lib/multiSectionPrompt";
import type { MultiSectionResult } from "@/lib/sectionTypes";

/**
 * Progress event types for streaming responses
 */
type ProgressEvent =
  | { type: "progress"; stage: Stage; message: string; detail?: string }
  | { type: "complete"; summary: SummaryResult; status: "completed" }
  | { type: "error"; error: string; details?: string };

/**
 * Summary stages for progress tracking
 */
type Stage = "fetching_transcript" | "analyzing_topics" | "generating_summary" | "building_timeline";

/**
 * Summary result structure
 */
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

/**
 * GET handler - Returns available models for the user
 */
export async function GET(req: NextRequest) {
  // Authenticate request
  const auth = await authenticateRequest(req);
  if (!auth.success) {
    return auth.response;
  }

  try {
    const models = await getAvailableModels(auth.userId);
    return NextResponse.json({ models });
  } catch {
    return NextResponse.json(
      { error: "Failed to get available models" },
      { status: 500 }
    );
  }
}

/**
 * Supported output languages for summaries
 */
type OutputLanguage = "de" | "en" | "fr" | "es" | "it";

const LANGUAGE_NAMES: Record<OutputLanguage, string> = {
  de: "German",
  en: "English",
  fr: "French",
  es: "Spanish",
  it: "Italian",
};

/**
 * POST handler - Generate a video summary
 * Accepts: { url: string, detailLevel?: number, language?: OutputLanguage }
 * Returns: Streaming progress events
 */
export async function POST(req: NextRequest) {
  // Authenticate request first
  const auth = await authenticateRequest(req);
  if (!auth.success) {
    return auth.response;
  }

  // Rate limit by userId (authenticated users get their own limit)
  const rateLimit = checkRateLimit(auth.userId, 10, 60 * 1000);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded",
        retryAfterMs: rateLimit.retryAfterMs,
        message: "Too many requests. Please wait before trying again."
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(Math.ceil((rateLimit.retryAfterMs || 60000) / 1000)),
          'X-RateLimit-Remaining': '0',
        }
      }
    );
  }

  const userId = auth.userId;
  const encoder = new TextEncoder();
  const stream = new TransformStream();
  const writer = stream.writable.getWriter();

  const writeProgress = async (event: ProgressEvent) => {
    await writer.write(encoder.encode(JSON.stringify(event) + "\n"));
  };

  // Process the request asynchronously
  (async () => {
    try {
      const body = await req.json();
      const { url, detailLevel = 3, language = "en" } = body as {
        url: string;
        detailLevel?: number;
        language?: OutputLanguage;
      };

      if (!url) {
        await writeProgress({
          type: "error",
          error: "URL is required",
        });
        await writer.close();
        return;
      }

      // Extract video ID
      let videoId: string;
      try {
        videoId = extractVideoId(url);
      } catch {
        await writeProgress({
          type: "error",
          error: "Invalid YouTube URL",
          details: "Could not extract video ID from the provided URL",
        });
        await writer.close();
        return;
      }

      // Check cache first (per-user cache)
      const existingSummary = await prisma.summary.findUnique({
        where: {
          videoId_userId: {
            videoId,
            userId,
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
            modelUsed: "glm-4.7", // Default for cached results
            source: "cache",
          },
          status: "completed",
        });
        await writer.close();
        return;
      }

      // Stage 1: Fetch Transcript
      await writeProgress({
        type: "progress",
        stage: "fetching_transcript",
        message: "Fetching video transcript...",
      });

      const transcriptResult = await fetchTranscript(url, userId);
      const { content: transcriptContent, hasTimestamps } = transcriptResult;

      // Log Supadata usage
      await logApiUsage(userId, "supadata", "transcript", hasTimestamps ? 1 : 2, 0);

      // Convert transcript content to string for storage and LLM processing
      const transcriptText = Array.isArray(transcriptContent)
        ? transcriptContent.map((s) => s.text).join(" ")
        : transcriptContent;

      // Calculate video duration from transcript segments
      let videoDurationMs = 0;
      if (Array.isArray(transcriptContent) && transcriptContent.length > 0) {
        const lastSegment = transcriptContent[transcriptContent.length - 1];
        videoDurationMs = lastSegment.offset + lastSegment.duration;
      }

      // Stage 2: Analyzing Topics (Smart Chunking)
      await writeProgress({
        type: "progress",
        stage: "analyzing_topics",
        message: "Analyzing content structure...",
      });

      const chunks = chunkTranscript(transcriptContent, hasTimestamps);

      // Stage 3: Generate Summary
      await writeProgress({
        type: "progress",
        stage: "generating_summary",
        message: "Generating summary...",
        detail: `Processing ${chunks.length} content sections`,
      });

      const { summary, modelUsed, tokensUsed, parsedSections, rawResponse } = await generateChapterBasedSummary(
        chunks,
        detailLevel,
        language as OutputLanguage,
        videoId,
        userId
      );

      // Log LLM usage
      await logApiUsage(userId, modelUsed, "summary", 0, tokensUsed || 0);

      // Extract title from summary or generate one
      const title = extractTitleFromSummary(summary) || `Video Summary - ${videoId}`;

      // Stage 4: Build Timeline (Topic Extraction)
      let topics: ExtractedTopic[] = [];
      if (hasTimestamps && videoDurationMs > 0) {
        await writeProgress({
          type: "progress",
          stage: "building_timeline",
          message: "Extracting topics for timeline...",
        });

        try {
          const topicResult = await extractTopics(
            transcriptText,
            summary,
            videoDurationMs,
            { userId }
          );
          topics = topicResult.topics;

          // Log LLM usage for topic extraction
          await logApiUsage(
            userId,
            topicResult.modelUsed,
            "topic_extraction",
            0,
            topicResult.tokensUsed || 0
          );
        } catch (topicError) {
          // Topic extraction is optional - continue without topics
          console.warn("Topic extraction failed:", topicError);
        }
      }

      // Save transcript segments if available
      const transcriptSegmentsData = Array.isArray(transcriptContent)
        ? transcriptContent.map((segment, index) => ({
            text: segment.text,
            offset: segment.offset,
            duration: segment.duration,
            order: index,
          }))
        : [];

      // Save to database
      const savedSummary = await prisma.summary.create({
        data: {
          videoId,
          userId,
          title,
          content: summary,
          rawResponse,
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
            create: parsedSections.sections.map((s) => ({
              type: s.type,
              title: s.title,
              content: s.content as any,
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

      // Return complete result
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
    } catch (error) {
      console.error("Summarize error:", error);

      // Provide user-friendly error messages based on error type
      let errorMessage = "Failed to generate summary";
      let errorDetails: string | undefined;

      if (error instanceof TranscriptError) {
        switch (error.code) {
          case "RATE_LIMIT_EXCEEDED":
            errorMessage = "Rate limit exceeded. Please wait a moment and try again.";
            break;
          case "QUOTA_EXCEEDED":
            errorMessage = "Monthly API quota exceeded. Please check your Supadata dashboard or wait for reset.";
            break;
          case "UNAUTHORIZED":
            errorMessage = "Invalid API key. Please check your Supadata API key in settings.";
            break;
          case "SUPADATA_NOT_CONFIGURED":
            errorMessage = "Supadata is not configured. Please add your API key in settings.";
            break;
          default:
            errorMessage = error.message;
        }
        errorDetails = `Error code: ${error.code}`;
      } else if (error instanceof Error) {
        errorMessage = error.message;
        errorDetails = error.stack;
      }

      await writeProgress({
        type: "error",
        error: errorMessage,
        details: errorDetails,
      });
    } finally {
      await writer.close().catch(() => {
        // Ignore close errors
      });
    }
  })();

  return new Response(stream.readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

interface GeneratedSummaryResult {
  summary: string;
  modelUsed: ModelId;
  tokensUsed?: number;
  parsedSections: MultiSectionResult;
  rawResponse: string;
}

async function generateChapterBasedSummary(
  chunks: TranscriptChunk[],
  detailLevel: number,
  language: OutputLanguage,
  videoId: string,
  userId: string
): Promise<GeneratedSummaryResult> {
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

  return {
    summary: result.response,
    modelUsed: result.modelUsed,
    tokensUsed: result.tokensUsed,
    parsedSections: parsed,
    rawResponse: result.response,
  };
}

/**
 * Extract title from the generated summary
 */
function extractTitleFromSummary(summary: string): string | null {
  // Look for **Title**: or # Title patterns
  const titlePatterns = [
    /\*\*Title\*\*:\s*(.+)/i,
    /^#\s+(.+)/m,
    /^Title:\s*(.+)/mi,
  ];

  for (const pattern of titlePatterns) {
    const match = summary.match(pattern);
    if (match && match[1]) {
      return match[1].trim();
    }
  }

  return null;
}

/**
 * Format milliseconds to human-readable time string
 */
function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
