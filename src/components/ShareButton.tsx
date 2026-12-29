'use client';

import { useRef, useState } from 'react';
import { Check, Link2, Share2, X } from 'lucide-react';
import { SITE_URL } from '@/lib/site-url';

/**
 * The one share control used across the app. On phones and tablets it opens the
 * device's own share sheet; elsewhere (or where there isn't one) it opens a
 * short menu. The shared page's Open Graph image supplies the preview card.
 */
export function ShareButton({
  path,
  shareText,
  title,
  label = 'Share',
  className = 'btn btn-ghost px-4 py-2 text-sm',
}: {
  /** Relative path on the canonical site, e.g. `/r/<token>`. */
  path: string;
  /** Pre-filled message; the link is added after it. */
  shareText: string;
  /** Title for the device's share sheet. */
  title: string;
  label?: string;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');
  const url = `${SITE_URL}${path}`;

  async function share() {
    // Desktop browsers can expose navigator.share too, but their system dialogs are
    // clumsier than a short menu, so only touch devices get the native sheet.
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title, text: shareText, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return; // closed the sheet
      }
    }
    setCopy('idle');
    dialog.current?.showModal();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy('done');
    } catch {
      setCopy('failed');
    }
  }

  const close = () => dialog.current?.close();
  const row = 'flex min-h-12 w-full items-center gap-3 rounded-2xl bg-pitch-700 px-4 py-3 text-left font-bold hover:bg-pitch-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';

  return (
    <>
      <button type="button" onClick={share} className={className}>
        <Share2 size={16} aria-hidden="true" /> {label}
      </button>
      <dialog
        ref={dialog}
        aria-label="Share"
        // The dialog has no padding of its own, so a click on it is a click on the backdrop.
        onClick={(e) => e.target === e.currentTarget && close()}
        className="m-auto w-[calc(100%-2rem)] max-w-xs rounded-3xl bg-pitch-800 p-0 text-chalk backdrop:bg-black/60"
      >
        <div className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="font-display text-2xl font-extrabold uppercase leading-none">Share</p>
            <button type="button" onClick={close} aria-label="Close" className="btn btn-ghost h-11 w-11 p-0">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-col gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${url}`)}`} target="_blank" rel="noopener noreferrer" onClick={close} className={row}>
              <WhatsAppIcon /> WhatsApp
            </a>
            <a
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={close}
              className={row}
            >
              <XIcon /> X
            </a>
            <button type="button" onClick={copyLink} className={row}>
              {copy === 'done' ? <Check size={18} className="text-gold" aria-hidden="true" /> : <Link2 size={18} className="text-gold" aria-hidden="true" />}
              <span aria-live="polite">{copy === 'done' ? 'Link copied' : copy === 'failed' ? 'Could not copy the link' : 'Copy link'}</span>
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

// Brand glyphs (simple-icons paths); lucide-react doesn't include brand marks.
function XIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden="true">
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden="true" className="text-[#25D366]">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}
