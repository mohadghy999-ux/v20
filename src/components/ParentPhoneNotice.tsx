import React from 'react';
import { PARENT_PHONE_WHATSAPP_NOTICE } from '../lib/phone';

interface ParentPhoneNoticeProps {
  error?: string | null;
  className?: string;
}

const WhatsAppGlyph: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.82 14.01c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.93-4.37-.14-.2-1.18-1.57-1.18-2.99s.75-2.12 1.01-2.41c.27-.29.59-.36.78-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.82 2.01.89 2.16.07.14.12.31.02.51-.1.2-.14.31-.29.49-.15.17-.3.38-.43.51-.15.14-.3.3-.13.59.17.29.76 1.25 1.63 2.03 1.12 1 2.06 1.31 2.35 1.46.29.15.46.12.63-.07.17-.2.73-.85.93-1.14.2-.29.39-.24.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
  </svg>
);

export const ParentPhoneNotice: React.FC<ParentPhoneNoticeProps> = ({ error, className = '' }) => {
  return (
    <div className={`space-y-1.5 ${className}`}>
      {error && (
        <p role="alert" className="text-[11px] font-bold text-rose-600 leading-relaxed">
          {error}
        </p>
      )}
      <div className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-2 text-[11px] font-medium leading-relaxed text-emerald-900">
        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
          <WhatsAppGlyph className="h-2.5 w-2.5" />
        </span>
        <span>{PARENT_PHONE_WHATSAPP_NOTICE}</span>
      </div>
    </div>
  );
};
