/**
 * The catalogue, indexed for the language on screen.
 *
 * One hook so a page needs neither the query nor the language plumbing: switch
 * to Hindi and every item name re-renders, because `i18n.language` is part of
 * the memo key.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { indexCatalog, type CatalogIndex } from '../lib/catalog.js';
import { useCatalog } from './useApi.js';

export function useCatalogNames(): CatalogIndex {
  const { i18n } = useTranslation();
  const { data } = useCatalog();
  return useMemo(() => indexCatalog(data?.items, i18n.language), [data?.items, i18n.language]);
}
