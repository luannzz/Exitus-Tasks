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
    xl: 'w-14 h-14 text-base',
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
        className={`rounded-full object-cover border border-line shadow-xs flex-shrink-0 ${sizeClasses} ${className}`}
      />
    );
  }

  // Avatares: círculo com iniciais em tons claros fixos (identificam a pessoa,
  // não seguem o tema). Iniciais em Noite para contraste AA em todos os tons.
  const colors = [
    'bg-[#86ABF8]',
    'bg-[#C4D7FB]',
    'bg-[#BCE1F0]',
    'bg-[#BCE7D8]',
    'bg-[#CFE7C5]',
    'bg-[#D5D0F9]',
    'bg-[#EDD4E6]',
  ];
  const charCodeSum = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const colorClass = colors[charCodeSum % colors.length];

  return (
    <div
      className={`rounded-full flex items-center justify-center font-semibold text-noite border-2 border-surface shadow-xs flex-shrink-0 select-none ${sizeClasses} ${colorClass} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};
