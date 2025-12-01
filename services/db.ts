import { Book, ReaderSettings, StoredAnalysis, StoredImage } from '../types';

const DB_NAME = 'ReadmaticDB';
const DB_VERSION = 2; // Incremented version for new stores
const STORE_BOOKS = 'books';
const STORE_FILES = 'files';
const STORE_SETTINGS = 'settings';
const STORE_ANALYSIS = 'analysis';
const STORE_IMAGES = 'images';

const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      
      // Version 1 Stores
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES); // Key is bookId
      }

      // Version 2 Stores
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS); // Key is 'user_settings'
      }
      if (!db.objectStoreNames.contains(STORE_ANALYSIS)) {
        db.createObjectStore(STORE_ANALYSIS, { keyPath: ['bookId', 'page'] });
      }
      if (!db.objectStoreNames.contains(STORE_IMAGES)) {
        db.createObjectStore(STORE_IMAGES, { keyPath: ['bookId', 'page'] });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

// --- Books & Files ---

export const saveBook = async (book: Book, file: ArrayBuffer): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_BOOKS, STORE_FILES], 'readwrite');
    const booksStore = transaction.objectStore(STORE_BOOKS);
    const filesStore = transaction.objectStore(STORE_FILES);

    // Initialize lastOpenedAt
    book.lastOpenedAt = Date.now();

    booksStore.put(book);
    filesStore.put(file, book.id);

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

export const updateBookProgress = async (id: string, page: number): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_BOOKS], 'readwrite');
    const store = transaction.objectStore(STORE_BOOKS);
    const request = store.get(id);

    request.onsuccess = () => {
      const book = request.result as Book;
      if (book) {
        book.lastReadPage = page;
        book.lastOpenedAt = Date.now(); // Update timestamp
        store.put(book);
      }
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

export const togglePageBookmark = async (bookId: string, page: number): Promise<number[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_BOOKS], 'readwrite');
    const store = transaction.objectStore(STORE_BOOKS);
    const request = store.get(bookId);

    request.onsuccess = () => {
      const book = request.result as Book;
      if (book) {
        const bookmarks = book.bookmarks || [];
        const index = bookmarks.indexOf(page);
        
        if (index === -1) {
          bookmarks.push(page);
          // Keep sorted
          bookmarks.sort((a, b) => a - b);
        } else {
          bookmarks.splice(index, 1);
        }
        
        book.bookmarks = bookmarks;
        store.put(book);
        resolve(bookmarks);
      } else {
        reject(new Error("Book not found"));
      }
    };
    request.onerror = () => reject(request.error);
  });
};

export const getBooks = async (): Promise<Book[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_BOOKS], 'readonly');
    const store = transaction.objectStore(STORE_BOOKS);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const getBookFile = async (id: string): Promise<ArrayBuffer> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_FILES], 'readonly');
    const store = transaction.objectStore(STORE_FILES);
    const request = store.get(id);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const deleteBook = async (id: string): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_BOOKS, STORE_FILES, STORE_ANALYSIS, STORE_IMAGES], 'readwrite');
    
    transaction.objectStore(STORE_BOOKS).delete(id);
    transaction.objectStore(STORE_FILES).delete(id);
    
    // Also clean up related cache
    // Note: Deleting range for compound key in IDB is complex without index, 
    // but for now we keep it simple or user can clear storage. 
    // Ideally we'd iterate and delete, but this covers main storage.
    
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

// --- Settings ---

export const saveSettings = async (settings: ReaderSettings): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_SETTINGS], 'readwrite');
    transaction.objectStore(STORE_SETTINGS).put(settings, 'user_settings');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

export const getSettings = async (): Promise<ReaderSettings | undefined> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_SETTINGS], 'readonly');
    const request = transaction.objectStore(STORE_SETTINGS).get('user_settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

// --- AI Cache (Analysis & Images) ---

export const savePageAnalysis = async (data: StoredAnalysis): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_ANALYSIS], 'readwrite');
    transaction.objectStore(STORE_ANALYSIS).put(data);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

export const getPageAnalysis = async (bookId: string, page: number): Promise<StoredAnalysis | undefined> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_ANALYSIS], 'readonly');
    const request = transaction.objectStore(STORE_ANALYSIS).get([bookId, page]);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const savePageImage = async (data: StoredImage): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_IMAGES], 'readwrite');
    transaction.objectStore(STORE_IMAGES).put(data);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

export const getPageImage = async (bookId: string, page: number): Promise<StoredImage | undefined> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_IMAGES], 'readonly');
    const request = transaction.objectStore(STORE_IMAGES).get([bookId, page]);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};