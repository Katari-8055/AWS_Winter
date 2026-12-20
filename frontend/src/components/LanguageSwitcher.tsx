/**
 * The language picker: a native select listing seven languages, each written
 * in its own script (English, हिन्दी, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી).
 *
 * A native <select> rather than a custom menu: it is keyboard- and
 * screen-reader-correct for free, and on a phone it opens the system picker a
 * volunteer already knows. The choice is remembered in localStorage, and
 * `<html lang>` follows it. English is the default for a first visit.
 */

import { useTranslation } from 'react-i18next';
import { ChevronDown, Languages } from 'lucide-react';
import {
  DEFAULT_LANGUAGE,
  isLanguageCode,
  LANGUAGES,
  rememberLanguage,
  type LanguageCode,
} from '../i18n/index.js';

export function LanguageSwitcher({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const { t, i18n } = useTranslation();
  const active: LanguageCode = isLanguageCode(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;

  const choose = (code: LanguageCode) => {
    rememberLanguage(code);
    void i18n.changeLanguage(code);
  };

  const styles =
    tone === 'dark'
      ? {
          wrap: 'border-white/20 bg-white/10 text-white focus-within:outline-amber',
          icon: 'text-white/60',
          option: 'text-ink',
        }
      : {
          wrap: 'border-line bg-surface text-ink focus-within:outline-accent-blue',
          icon: 'text-ink-faint',
          option: '',
        };

  return (
    <label
      className={`relative inline-flex min-h-[36px] items-center rounded-control border focus-within:outline-2 focus-within:outline-offset-2 ${styles.wrap}`}
    >
      <span className="sr-only">{t('app.chooseLanguage')}</span>
      <Languages
        className={`pointer-events-none absolute left-2.5 h-3.5 w-3.5 ${styles.icon}`}
        aria-hidden="true"
      />
      <select
        value={active}
        lang={active}
        onChange={(e) => {
          if (isLanguageCode(e.target.value)) choose(e.target.value);
        }}
        className="cursor-pointer appearance-none bg-transparent py-1.5 pl-8 pr-8 text-sm font-semibold focus:outline-none"
      >
        {LANGUAGES.map((language) => (
          <option
            key={language.code}
            value={language.code}
            lang={language.code}
            className={styles.option}
          >
            {language.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className={`pointer-events-none absolute right-2.5 h-4 w-4 ${styles.icon}`}
        aria-hidden="true"
      />
    </label>
  );
}
