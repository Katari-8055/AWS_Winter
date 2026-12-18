/**
 * English / Hindi, as two buttons rather than a select.
 *
 * Two options do not need a dropdown, and a volunteer looking for Hindi should
 * see the word "हिन्दी" on screen rather than have to open a menu to find it.
 * The choice is remembered in localStorage, and `<html lang>` follows it.
 */

import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import { isLanguageCode, LANGUAGES, rememberLanguage, type LanguageCode } from '../i18n/index.js';

export function LanguageSwitcher({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const { t, i18n } = useTranslation();
  const active: LanguageCode = isLanguageCode(i18n.language) ? i18n.language : 'en';

  const choose = (code: LanguageCode) => {
    rememberLanguage(code);
    void i18n.changeLanguage(code);
  };

  const base =
    'rounded-md px-2 py-1 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2';
  const styles =
    tone === 'dark'
      ? {
          wrap: 'border-white/20 bg-white/10',
          on: 'bg-amber text-navy',
          off: 'text-white/70 hover:text-white focus-visible:outline-amber',
          icon: 'text-white/60',
        }
      : {
          wrap: 'border-line bg-surface',
          on: 'bg-amber text-navy',
          off: 'text-ink-soft hover:text-ink focus-visible:outline-accent-blue',
          icon: 'text-navy/40',
        };

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-control border p-1 ${styles.wrap}`}
      role="group"
      aria-label={t('app.chooseLanguage')}
    >
      <Languages className={`ml-1 h-3.5 w-3.5 shrink-0 ${styles.icon}`} aria-hidden="true" />
      {LANGUAGES.map((language) => (
        <button
          key={language.code}
          type="button"
          lang={language.code}
          onClick={() => choose(language.code)}
          aria-pressed={active === language.code}
          className={`${base} ${active === language.code ? styles.on : styles.off}`}
        >
          {language.label}
        </button>
      ))}
    </div>
  );
}
