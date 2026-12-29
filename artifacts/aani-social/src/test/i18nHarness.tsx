import { createRoot } from 'react-dom/client';

import { LANGUAGES, initLanguage, setLanguage, useTranslation } from '@/i18n';

initLanguage();

function I18nHarness() {
  const { t, language } = useTranslation();
  return (
    <div style={{ padding: 16, fontFamily: 'sans-serif' }}>
      <div data-testid="current-language">{language}</div>
      <div role="radiogroup" aria-label={t('settings.languageLabel')}>
        {LANGUAGES.map(item => (
          <button
            key={item.code}
            type="button"
            role="radio"
            aria-checked={language === item.code}
            data-lang={item.code}
            style={{ display: 'block', margin: '8px 0', padding: 8, border: '1px solid #999' }}
            onClick={() => setLanguage(item.code, { persist: true })}
          >
            {t(item.code === 'ar' ? 'settings.arabicLabel' : item.code === 'ckb' ? 'settings.kurdishLabel' : 'settings.englishLabel')}
          </button>
        ))}
      </div>
      <div data-testid="nav-feed">{t('navigation.feed')}</div>
      <div data-testid="nav-profile">{t('navigation.profile')}</div>
      <div data-testid="language-title">{t('settings.language')}</div>
      <div data-testid="empty-state">{t('notifications.empty')}</div>
      <div data-testid="error-message">{t('errors.network')}</div>
      <p data-testid="long-text" style={{ maxWidth: '100%', overflowWrap: 'anywhere', lineHeight: 1.6 }}>
        {t('errors.offlinePreviewNote')}
      </p>
      <div data-testid="font-note">{t('settings.fontDefaultNote', { size: 24 })}</div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<I18nHarness />);
