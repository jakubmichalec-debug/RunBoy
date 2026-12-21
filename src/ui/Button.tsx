import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-cobalt text-white active:bg-cobalt-deep disabled:bg-line disabled:text-muted',
  secondary: 'border-2 border-ink/15 bg-panel text-ink active:bg-chalk disabled:text-muted',
  quiet: 'text-cobalt underline-offset-4 active:underline',
  danger: 'bg-alarm text-white active:brightness-90',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'lg' | 'md';
}

/** Big touch targets: 64 px for the main action, 52 px for the rest. */
export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: ButtonProps) {
  const height = size === 'lg' ? 'min-h-16 text-xl' : 'min-h-13 text-lg';
  return (
    <button
      type={type}
      className={`${height} rounded-2xl px-5 font-semibold transition-colors ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}
