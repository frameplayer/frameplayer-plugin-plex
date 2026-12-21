<script lang="ts">
  // The mark of a title for a player that has no place for it in the title's line: a button in the row that plays it,
  // right after its buttons. It names the mark in a word; one that is set stands out as a filled button, and its
  // label says what the next press does.
  import { t } from '@frameplayer/plugin';
  import type { Marks } from './Marks.svelte';

  let { marks }: { marks: Marks } = $props();
</script>

<fp-button kind={marks.watched ? 'normal' : 'quiet'} icon="check" label={marks.watched ? t('mark.unwatched') : t('mark.watched')} busy={marks.busy} onpress={marks.press}>
  {t('mark.watched_short')}
</fp-button>
