import React, { useEffect, useState } from 'react';

interface AvatarImageProps {
  src: string;
  alt: string;
  fallbackText: string;
  sizeClass?: string;
}

export const AvatarImage: React.FC<AvatarImageProps> = ({
  src,
  alt,
  fallbackText,
  sizeClass = 'h-9 w-9',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        aria-label={alt}
        className={`${sizeClass} shrink-0 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center text-xs font-semibold`}
      >
        {fallbackText.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} shrink-0 rounded-full object-cover object-top border border-slate-200 dark:border-slate-700`}
    />
  );
};
