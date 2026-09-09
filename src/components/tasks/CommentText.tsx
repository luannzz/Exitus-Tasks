import React from 'react';
import { WorkspaceMember } from '../../types/index.ts';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Parser inline leve: negrito (**x**), sublinhado (__x__), itálico (*x*),
// links (http/https) e @menções contra a lista real de membros do workspace.
// Nunca usa dangerouslySetInnerHTML — tudo vira nós/texto React (auto-escapado).
function parseInline(line: string, members: WorkspaceMember[]): React.ReactNode[] {
  const mentionNames = members
    .map((m) => m.displayName)
    .filter((n): n is string => Boolean(n))
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);

  const patternParts = [
    '(\\*\\*[^*\\n]+\\*\\*)', // 1: negrito
    '(__[^_\\n]+__)', // 2: sublinhado
    '(\\*[^*\\n]+\\*)', // 3: itálico
    '(https?://[^\\s]+)', // 4: link
  ];
  if (mentionNames.length > 0) {
    patternParts.push(`(@(?:${mentionNames.join('|')}))`); // 5: menção
  }
  const pattern = new RegExp(patternParts.join('|'), 'g');

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line))) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const [full, bold, underline, italic, link, mention] = match;

    if (bold) {
      nodes.push(<strong key={keyIdx++}>{bold.slice(2, -2)}</strong>);
    } else if (underline) {
      nodes.push(<u key={keyIdx++}>{underline.slice(2, -2)}</u>);
    } else if (italic) {
      nodes.push(<em key={keyIdx++}>{italic.slice(1, -1)}</em>);
    } else if (link) {
      nodes.push(
        <a
          key={keyIdx++}
          href={link}
          target="_blank"
          rel="noreferrer"
          className="text-indigo-600 underline hover:text-indigo-700 break-all"
        >
          {link}
        </a>
      );
    } else if (mention) {
      nodes.push(
        <span key={keyIdx++} className="font-semibold text-indigo-600 bg-indigo-50 rounded px-1">
          {mention}
        </span>
      );
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

// Extrai os userIds dos membros mencionados (@Nome Completo) em um texto,
// usado tanto para destacar a menção quanto para disparar notificações.
export function extractMentionedMemberIds(
  text: string,
  members: WorkspaceMember[],
  excludeUserId?: string
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const sorted = [...members].sort((a, b) => (b.displayName?.length || 0) - (a.displayName?.length || 0));

  sorted.forEach((m) => {
    if (!m.displayName || m.userId === excludeUserId || seen.has(m.userId)) return;
    const re = new RegExp(`@${escapeRegExp(m.displayName)}\\b`);
    if (re.test(text)) {
      seen.add(m.userId);
      found.push(m.userId);
    }
  });

  return found;
}

interface CommentTextProps {
  text: string;
  members: WorkspaceMember[];
  className?: string;
}

// Renderiza o texto do comentário com formatação leve (negrito/itálico/sublinhado),
// listas ("- item"), links clicáveis e @menções destacadas — sempre como
// elementos React, preservando TaskComment.text como string simples no banco.
export const CommentText: React.FC<CommentTextProps> = ({ text, members, className = '' }) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listBuffer: string[] = [];
  let blockKey = 0;

  const flushList = () => {
    if (listBuffer.length > 0) {
      blocks.push(
        <ul key={`list-${blockKey++}`} className="list-disc list-inside space-y-0.5 my-1">
          {listBuffer.map((item, i) => (
            <li key={i}>{parseInline(item, members)}</li>
          ))}
        </ul>
      );
      listBuffer = [];
    }
  };

  lines.forEach((line, idx) => {
    const listMatch = line.match(/^\s*-\s+(.*)/);
    if (listMatch) {
      listBuffer.push(listMatch[1]);
      return;
    }
    flushList();
    blocks.push(
      <React.Fragment key={`line-${blockKey++}`}>
        {parseInline(line, members)}
        {idx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
  flushList();

  return (
    <div className={`whitespace-pre-wrap leading-relaxed break-words ${className}`}>{blocks}</div>
  );
};
