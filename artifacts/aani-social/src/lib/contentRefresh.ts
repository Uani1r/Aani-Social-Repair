export interface ContentRefreshEventDetail {
  waitUntil: (request: Promise<unknown>) => void;
  /** طلب تحديث يدوي صريح من المستخدم (زر التحديث أو السحب للتحديث). */
  explicit?: boolean;
}

export function registerContentRefreshRequest(event: Event, request: Promise<unknown>): void {
  const detail = (event as CustomEvent<ContentRefreshEventDetail>).detail;
  if (typeof detail?.waitUntil === 'function') detail.waitUntil(request);
}

/** هل حدث التحديث هذا طلباً يدوياً صريحاً من المستخدم؟ (زر التحديث/السحب للتحديث) */
export function isExplicitRefreshEvent(event: Event): boolean {
  return (event as CustomEvent<ContentRefreshEventDetail>).detail?.explicit === true;
}

export function requestContentRefresh(options: { explicit?: boolean } = {}): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();

  const requests: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent<ContentRefreshEventDetail>('aani:content-refresh', {
    detail: {
      explicit: options.explicit !== false,
      waitUntil: request => requests.push(Promise.resolve(request)),
    },
  }));

  return Promise.allSettled(requests).then(() => undefined);
}
