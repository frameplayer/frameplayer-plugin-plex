// What the player can play, said to the server in the server's own terms ("Profile Augmentations" of its
// documentation).
//
// The plugin does not decide what is converted. It tells the server which codecs the player decodes, and how much the
// viewer lets a stream weigh, and the server answers each film with the file as it is or with a stream it makes.

import type { Capabilities } from '@frameplayer/plugin';

/** The player names codecs and containers as FFmpeg does; where Plex has another name for one, this is it. */
const PLEX_NAMES: Record<string, string[]> = {
  dts: ['dca'], pcm: ['pcm', 'lpcm'], ts: ['mpegts', 'ts'], m2ts: ['mpegts', 'm2ts'], pgs: ['pgs'], vobsub: ['vobsub', 'dvd_subtitle'],
};
const named = (list: readonly string[]) => [...new Set(list.flatMap((name) => PLEX_NAMES[name] ?? [name]))];

// For a player that could not say: it is mpv, and these are what it plays.
const CONTAINERS = ['mkv', 'mp4', 'mov', 'm4v', 'avi', 'webm', 'ts', 'm2ts', 'mpeg', 'mpg', 'wmv', 'asf', 'flv', 'ogg', '3gp', 'vob'];
const VIDEO = ['h264', 'hevc', 'av1', 'vp9', 'vp8', 'mpeg4', 'msmpeg4v3', 'mpeg2video', 'mpeg1video', 'vc1', 'wmv3', 'h263', 'theora'];
const AUDIO = ['aac', 'ac3', 'eac3', 'dts', 'truehd', 'flac', 'alac', 'opus', 'vorbis', 'mp3', 'mp2', 'pcm', 'wmav2', 'wmapro'];
const SUBTITLES = ['srt', 'ass', 'ssa', 'vtt', 'webvtt', 'mov_text', 'pgs', 'vobsub', 'dvb_subtitle', 'smi', 'eia_608', 'cc_dec', 'ttml'];

/** What a server may convert into, of what the player decodes, best first. H.264 first: any server makes it fast. */
const MAKE_VIDEO = ['h264', 'hevc'];
const MAKE_AUDIO = ['aac', 'ac3', 'eac3', 'mp3', 'opus', 'flac'];

/** The profile of the player's decoders: a list of directives the server adds to its plainest one. */
export function clientProfile(capabilities: Partial<Capabilities> | null | undefined): string {
  const has = (list: readonly string[] | undefined, all: readonly string[]) => (list?.length ? list : all);
  const video = has(capabilities?.video, VIDEO);
  const audio = has(capabilities?.audio, AUDIO);
  // More containers than the player names: it opens them all, and a film's extension may be any of them.
  const containers = named([...new Set([...has(capabilities?.containers, CONTAINERS), ...CONTAINERS])]);
  const make = (wanted: readonly string[], can: readonly string[]) => {
    const both = wanted.filter((codec) => can.includes(codec));
    return (both.length ? both : wanted.slice(0, 1)).join(',');
  };
  const out = [
    `add-direct-play-profile(type=videoProfile&container=${containers.join(',')}&videoCodec=${named(video).join(',')}&audioCodec=${named(audio).join(',')}&subtitleCodec=${SUBTITLES.join(',')})`,
    `add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=${make(MAKE_VIDEO, video)}&audioCodec=${make(MAKE_AUDIO, audio)}&replace=true)`,
  ];
  // A picture larger than the player decodes is the one thing a codec's name does not say.
  const most = capabilities?.maxResolution;
  if (most?.width && most.height) {
    for (const [name, value] of [['video.width', most.width], ['video.height', most.height]]) {
      out.push(`add-limitation(scope=videoCodec&scopeName=*&type=upperBound&name=${name}&value=${value})`);
    }
  }
  return out.join('+');
}
