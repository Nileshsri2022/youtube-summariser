export interface BulletItem {
  timeRange: string;
  title: string;
  description: string;
  youtubeUrl?: string;
}

export function parseBulletItems(
  items: string[],
  videoId: string
): BulletItem[] {
  return items.map((item) => {
    const trimmed = item.trim();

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
