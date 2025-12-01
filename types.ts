export interface Book {
  id: string;
  title: string;
  author?: string;
  coverImage?: string; // Data URL or placeholder
  lastReadPage: number;
  totalPages: number;
  addedAt: number;
  lastOpenedAt?: number;
  bookmarks: number[];
}

export interface PageAnalysis {
  summary: string;
  facts: string[];
  graphicNovelPrompt: string;
}

export interface AIState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

export type Theme = 'dark' | 'light' | 'sepia';
export type FontSize = 'small' | 'medium' | 'large';
export type TextAlign = 'left' | 'justify';
export type ZoomMode = '100%' | 'fit-width' | 'fit-page';

export interface ReaderSettings {
  theme: Theme;
  fontSize: FontSize;
  textAlign: TextAlign;
  zoomMode: ZoomMode;
}

export interface StoredAnalysis extends PageAnalysis {
  bookId: string;
  page: number;
}

export interface StoredImage {
  bookId: string;
  page: number;
  url: string;
}