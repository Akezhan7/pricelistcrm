import React from 'react';
import getImageUrl from '../utils/image';

export function SupplierReplacementPhoto({ path }: { path?: string }) {
  const url = getImageUrl(path);
  if (!url) return null;

  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-caption font-medium hover:underline">
      <img src={url} alt="" className="h-12 w-12 rounded-md border border-border-subtle object-cover" loading="lazy" />
      Открыть фото аналога
    </a>
  );
}
