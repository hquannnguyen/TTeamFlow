import React from 'react';

interface LinkifiedTextProps {
  text: string;
  memberNames?: string[];
  highlightMentions?: boolean;
}

const URL_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

function splitTrailingPunctuation(rawUrl: string): {
  cleanUrl: string;
  trailing: string;
} {
  let cleanUrl = rawUrl;
  let trailing = '';
  while (/[.,!?;:)\]]$/.test(cleanUrl)) {
    const lastChar = cleanUrl.slice(-1);
    // Keep balanced closing parenthesis if URL contains '('
    if (
      lastChar === ')' &&
      (cleanUrl.match(/\(/g)?.length ?? 0) >=
        (cleanUrl.match(/\)/g)?.length ?? 0)
    ) {
      break;
    }
    trailing = lastChar + trailing;
    cleanUrl = cleanUrl.slice(0, -1);
  }
  return { cleanUrl, trailing };
}

function renderMentionSegments(
  segment: string,
  memberNames: string[],
  keyPrefix: string,
): React.ReactNode[] {
  if (!segment) return [];

  if (memberNames.length > 0) {
    const sorted = [...memberNames]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (sorted.length > 0) {
      const mentionPattern = new RegExp(
        `(@(?:${sorted.join('|')}))(?=$|[\\s.,!?;:)\\]}])`,
        'g',
      );
      return segment.split(mentionPattern).map((part, idx) => {
        if (part.startsWith('@') && idx % 2 === 1) {
          return (
            <span key={`${keyPrefix}-m-${idx}`} className="comment-mention-tag">
              {part}
            </span>
          );
        }
        return part;
      });
    }
  }

  return segment
    .split(/(@[^\s@]+(?:\s+[^\s@]+)?)/g)
    .map((part, idx) =>
      part.startsWith('@') ? (
        <span key={`${keyPrefix}-m-${idx}`} className="comment-mention-tag">
          {part}
        </span>
      ) : (
        part
      ),
    );
}

export function LinkifiedText({
  text,
  memberNames = [],
  highlightMentions = false,
}: LinkifiedTextProps) {
  if (!text) return null;

  const segments = text.split(URL_REGEX);

  return (
    <>
      {segments.map((part, idx) => {
        if (!part) return null;
        if (/^https?:\/\//i.test(part)) {
          const { cleanUrl, trailing } = splitTrailingPunctuation(part);
          return (
            <React.Fragment key={`u-${idx}`}>
              <a
                href={cleanUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="task-inline-link"
                onClick={(e) => e.stopPropagation()}
              >
                {cleanUrl}
              </a>
              {trailing}
            </React.Fragment>
          );
        }

        if (highlightMentions) {
          return (
            <React.Fragment key={`t-${idx}`}>
              {renderMentionSegments(part, memberNames, `t-${idx}`)}
            </React.Fragment>
          );
        }

        return <React.Fragment key={`p-${idx}`}>{part}</React.Fragment>;
      })}
    </>
  );
}
