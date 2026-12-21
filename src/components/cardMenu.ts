// A card's own menu, behind its "…" and a right click: the marks that apply to the title, and its page in Plex's own
// web app. Spread beside `cardOf`: `<fp-card {...cardOf(api, item)} {...menuOf(item)} onpress={…} />`. A player before
// 2.0.0-beta.119 opens none: there the marks are on the title's page alone.

import { app, log, t, toast } from '@frameplayer/plugin';
import type { Item } from '../plex/types';
import { marksFor, webPage } from '../lib/items';
import { setWatched } from '../state/library';
import { plex } from '../state/session.svelte';

export interface CardMenu {
  menu?: { id: string; icon: 'check' | 'cross' | 'external'; label: string }[];
  onmenu?: (e: { id: string }) => void;
}

const say = (text: string) => void toast(text).catch(() => {});

/** None for what is no title: a collection, a playlist. */
export function menuOf(item: Item): CardMenu {
  const marks = marksFor(item);
  if (!marks) return {};
  const id = item.ratingKey;
  const page = webPage(plex.account?.server?.serverId, id);
  return {
    menu: [
      ...(marks.watched ? [{ id: 'watched', icon: 'check' as const, label: t('mark.watched') }] : []),
      ...(marks.unwatched ? [{ id: 'unwatched', icon: 'cross' as const, label: t('mark.unwatched') }] : []),
      ...(page ? [{ id: 'web', icon: 'external' as const, label: t('menu.web') }] : []),
    ],
    onmenu: (e) => {
      if (e.id === 'web') {
        // At once, in the viewer's press: the player opens no page later than that.
        if (page) {
          app.openExternal(page).catch((why) => {
            log.warn('page:', String((why as Error)?.message ?? why));
            say(t('error.page'));
          });
        }
      } else if (e.id === 'watched' || e.id === 'unwatched') {
        setWatched(id, e.id === 'watched').catch(() => say(t('error.unreachable')));
      }
    },
  };
}
