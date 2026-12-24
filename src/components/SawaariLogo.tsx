import React from 'react';

interface SawaariLogoProps {
  variant?: 'full' | 'icon' | 'badge';
  className?: string;
  withBg?: boolean;
}

const SAWAARI_LOGO_SRC = '/assets/aistudio/Logo_png_7868d7a5.png';

export const SawaariLogo: React.FC<SawaariLogoProps> = ({
  variant = 'full',
  className = 'w-full h-auto',
  withBg = false,
}) => {
  const isBadge = variant === 'badge' || withBg;

  return (
    <img
      src={SAWAARI_LOGO_SRC}
      alt="Sawaari Logo"
      draggable={false}
      className={`${isBadge ? 'object-contain' : 'object-contain'} ${className}`}
    />
  );
};

export default SawaariLogo;

