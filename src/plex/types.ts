// What a Plex Media Server and plex.tv say, as far as the plugin reads them. Every field may be missing: servers
// differ by version, and an item says less in a list than in its own answer. The names are the server's.

export type ItemType = 'movie' | 'show' | 'season' | 'episode' | 'collection' | 'playlist' | 'clip' | (string & {});

export interface Stream {
  /** A number in an item's answer, a string in a decision's: compare as strings. */
  id: number | string;
  /** 1 video, 2 audio, 3 subtitles. */
  streamType: number;
  codec?: string;
  /** Its place in the file; none for a file beside it. */
  index?: number;
  /** Where a file beside the film is had: its absence says the track is inside the film. */
  key?: string;
  languageCode?: string;
  language?: string;
  title?: string;
  /** "English (AAC Stereo)". */
  displayTitle?: string;
  /** The same with the track's own title and "External" for a file. */
  extendedDisplayTitle?: string;
  /** The file's own first choice. */
  default?: boolean;
  /** The one the server plays for this viewer. */
  selected?: boolean;
  colorTrc?: string;
  DOVIPresent?: boolean;
}

export interface Part {
  id: number | string;
  /** `/library/parts/64/1797873439/file.mkv`. */
  key?: string;
  duration?: number;
  container?: string;
  /** In a decision: `directplay` or `transcode`. */
  decision?: string;
  Stream?: Stream[];
}

/** A version of a title. */
export interface Media {
  id: number | string;
  bitrate?: number;
  width?: number;
  height?: number;
  /** `4k`, `1080`, `720`, `480`, `sd`. */
  videoResolution?: string;
  videoCodec?: string;
  container?: string;
  /** In a decision: the version it is about. */
  selected?: boolean;
  /** More than one when a film is cut into several files. */
  Part?: Part[];
}

/** A person, a genre: whatever the server ties to an item by a word. */
export interface Tag {
  id?: number | string;
  tag?: string;
  /** A person's number that is the same on every server. */
  tagKey?: string;
  /** The part played. */
  role?: string;
  thumb?: string;
}

export interface Marker {
  /** `intro`, `credits`, `commercial`. */
  type?: string;
  startTimeOffset?: number;
  endTimeOffset?: number;
}

export interface Chapter {
  tag?: string;
  startTimeOffset?: number;
}

/** Times are milliseconds, dates are seconds since 1970, ratings are out of ten. */
export interface Item {
  ratingKey: string;
  type?: ItemType;
  title?: string;
  originalTitle?: string;
  /** "Director's Cut". */
  editionTitle?: string;
  summary?: string;
  tagline?: string;
  year?: number;
  duration?: number;
  contentRating?: string;
  /** The critics', and whose it is: `rottentomatoes://image.rating.ripe`. */
  rating?: number;
  ratingImage?: string;
  audienceRating?: number;
  Genre?: Tag[];
  Role?: Tag[];
  Director?: Tag[];
  Writer?: Tag[];
  Media?: Media[];
  Chapter?: Chapter[];
  Marker?: Marker[];
  /** Its numbers in the public catalogs: `imdb://tt0013442`, `tmdb://653`. */
  Guid?: { id?: string }[];
  /** The agent's own name for it; an older agent's holds a catalog's number. */
  guid?: string;
  /** How a show's episodes are numbered, where the viewer changed it: `tvdbDvd`, `tvdbAbsolute`… */
  showOrdering?: string;
  /** Asked for with `includeOnDeck`: the episode to watch next. */
  OnDeck?: { Metadata?: Item | Item[] };

  // The viewer's own.
  viewOffset?: number;
  viewCount?: number;
  lastViewedAt?: number;
  /** A show's or a season's episodes, all and seen. */
  leafCount?: number;
  viewedLeafCount?: number;
  /** A collection's titles. */
  childCount?: number;

  // An episode's place: its season is the parent, its show the grandparent. A season's show is its parent.
  index?: number;
  parentIndex?: number;
  parentRatingKey?: string;
  parentTitle?: string;
  grandparentRatingKey?: string;
  grandparentTitle?: string;

  // Pictures: addresses on the server.
  thumb?: string;
  art?: string;
  parentThumb?: string;
  grandparentThumb?: string;
  grandparentArt?: string;
  /** A playlist's, made of its titles. */
  composite?: string;
}

/** A library, a genre, a person the search found. */
export interface Directory extends Tag {
  key?: string;
  type?: string;
  title?: string;
  composite?: string;
  art?: string;
  thumb?: string;
  updatedAt?: number;
  /** Moves on when what a library holds changed. */
  contentChangedAt?: number;
  /** Kept off the home page (1), or off the search too (2). */
  hidden?: number;
}

export interface Hub {
  type?: string;
  hubIdentifier?: string;
  Metadata?: Item[];
  Directory?: Directory[];
}

/** What every answer of the server is in. */
export interface Container {
  size?: number;
  totalSize?: number;
  machineIdentifier?: string;
  version?: string;
  friendlyName?: string;
  Metadata?: Item[];
  Directory?: Directory[];
  Hub?: Hub[];
  /** To a report of where a film is: `ignore` when the server made nothing of it; and how often it was seen by now. */
  playbackState?: string;
  viewCount?: number;
  /** 1000 the file as it is, 1001 converted; 2000 and on: it will not play, and `generalDecisionText` says why. */
  generalDecisionCode?: number;
  generalDecisionText?: string;
}

// ---- plex.tv ----

export interface Pin {
  id?: number;
  /** Four letters and digits, typed at plex.tv/link. */
  code?: string;
  /** Seconds. */
  expiresIn?: number;
  authToken?: string | null;
}

export interface Connection {
  uri: string;
  protocol?: string;
  address?: string;
  port?: number;
  local?: boolean;
  relay?: boolean;
}

/** A device of the account: the servers among them are the ones that `provides` says so of. */
export interface Resource {
  name?: string;
  clientIdentifier: string;
  provides?: string;
  accessToken?: string;
  /** The viewer's own, not one shared with them. */
  owned?: boolean;
  presence?: boolean;
  httpsRequired?: boolean;
  connections?: Connection[];
}
