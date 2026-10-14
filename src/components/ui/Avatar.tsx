import React from 'react';

interface AvatarProps {
  name?: string;
  photoURL?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  name = 'U',
  photoURL,
  size = 'md',
  className = '',
}) => {
  const sizeClasses = {
    xs: 'w-6 h-6 text-[10px]',
    sm: 'w-7 h-7 text-xs',
    md: 'w-8 h-8 text-xs',
    lg: 'w-10 h-10 text-sm',
    xl: 'w-14 h-14 text-base font-medium',
  }[size];

  const getInitials = (n: string) => {
    if (!n) return 'U';
    const parts = n.trim().split(' ');
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  if (photoURL) {
    return (
      <img
        src={photoURL}
        alt={name}
        referrerPolicy="no-referrer"
        className={`rounded-full object-cover border border-slate-200 shadow-xs flex-shrink-0 ${sizeClasses} ${className}`}
      />
    );
  }

  // Avatares do DS: círculo com iniciais em tons de disciplina (tom claro,
  // segmento Básico). Iniciais em Noite/Grafite para contraste AA.
  const colors = [
    'bg-[#81ABFA] text-[#162C75]',
    'bg-[#C4D7FB] text-[#162C75]',
    'bg-[#BCE1F0] text-[#2E2E32]',
    'bg-[#BCE7D8] text-[#2E2E32]',
    'bg-[#CFE7C5] text-[#2E2E32]',
    'bg-[#D5D0F9] text-[#2E2E32]',
    'bg-[#EDD4E6] text-[#2E2E32]',
  ];
  const charCodeSum = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const colorClass = colors[charCodeSum % colors.length];

  return (
    <div
      className={`rounded-full flex items-center justify-center font-extrabold border-2 border-white shadow-xs flex-shrink-0 select-none ${sizeClasses} ${colorClass} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};
