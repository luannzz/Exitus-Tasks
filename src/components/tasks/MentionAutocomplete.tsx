import React from 'react';
import { WorkspaceMember } from '../../types/index.ts';
import { Avatar } from '../ui/Avatar.tsx';

interface MentionAutocompleteProps {
  query: string;
  members: WorkspaceMember[];
  onSelect: (member: WorkspaceMember) => void;
}

// Dropdown simples de @menção: filtra os membros do workspace já carregados
// no WorkspaceContext (sem nenhuma nova consulta) pelo texto digitado após "@".
export const MentionAutocomplete: React.FC<MentionAutocompleteProps> = ({
  query,
  members,
  onSelect,
}) => {
  const suggestions = members
    .filter((m) => m.displayName?.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 6);

  if (suggestions.length === 0) return null;

  return (
    <div className="absolute bottom-full left-0 mb-1 w-64 max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-10">
      {suggestions.map((m) => (
        <button
          key={m.id}
          type="button"
          // onMouseDown (não onClick) evita que o blur do textarea dispare antes do clique
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(m);
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left hover:bg-indigo-50 transition-colors"
        >
          <Avatar name={m.displayName} photoURL={m.photoURL} size="xs" />
          <span className="text-xs font-medium text-slate-700 truncate">{m.displayName}</span>
        </button>
      ))}
    </div>
  );
};
