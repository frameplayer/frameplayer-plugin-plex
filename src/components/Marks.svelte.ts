// The mark of a title: watched or not. One keep of it for a page, drawn two ways: as the
// round button at the end of the title's line (`actions`, a player from 2.0.0-beta.104), or as a button in the
// row that plays the title (`TitleMarks`, for a player before that, which leaves `actions` out).

import { app, t, toast } from '@frameplayer/plugin';
import type { Item } from '../plex/types';
import { playerSince } from '../lib/util';
import { isWatched } from '../lib/items';
import { setWatched } from '../state/library';

export class Marks {
  readonly #item: () => Item;
  // What the server said, until a press here says otherwise; the page's next answer about the item takes over.
  watched = $derived.by(() => isWatched(this.#item()));
  busy = $state(false);
  /** Whether the player draws `actions`: else the page draws the buttons itself. */
  readonly inTitle = playerSince(app.version, 104);

  constructor(item: () => Item) {
    this.#item = item;
  }

  /** What `fp-detail` is given as `actions`. A label is the same whether the mark is set or not. */
  get actions() {
    return [
      { id: 'watched', icon: 'check' as const, label: t('mark.watched_short'), on: this.watched, busy: this.busy },
    ];
  }

  press = async (): Promise<void> => {
    if (this.busy) return;
    this.busy = true;
    try {
      await setWatched(this.#item().ratingKey, !this.watched);
      this.watched = !this.watched;
    } catch {
      void toast(t('error.unreachable')).catch(() => {});
    } finally {
      this.busy = false;
    }
  };
}
