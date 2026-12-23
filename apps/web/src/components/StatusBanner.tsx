interface StatusBannerProps {
  message: string;
  type: 'success' | 'error' | 'warning';
}

const COLORS = {
  success: 'bg-green-100 text-green-900',
  error: 'bg-red-100 text-red-900',
  warning: 'bg-yellow-100 text-yellow-900',
};

export function StatusBanner({ message, type }: StatusBannerProps) {
  return (
    <p role={type === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 font-semibold ${COLORS[type]}`}>
      {message}
    </p>
  );
}
