import React, { useState, useEffect } from 'react';
import { Book } from '../types';
import { getBooks, saveBook, deleteBook } from '../services/db';
import { Upload, BookOpen, Trash2, Plus, Bookmark } from 'lucide-react';
import { loadPDF, generatePDFCover } from '../services/pdfService';

interface LibraryProps {
  onSelectBook: (bookId: string, page?: number) => void;
}

export const Library: React.FC<LibraryProps> = ({ onSelectBook }) => {
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    loadBooks();
  }, []);

  const loadBooks = async () => {
    try {
      const storedBooks = await getBooks();
      // Sort by lastOpenedAt (recency) -> then addedAt
      setBooks(storedBooks.sort((a, b) => {
        const dateA = a.lastOpenedAt || a.addedAt;
        const dateB = b.lastOpenedAt || b.addedAt;
        return dateB - dateA;
      }));
    } catch (e) {
      console.error("Failed to load library", e);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const file = files[0];
    if (file.type !== 'application/pdf') {
      alert("Please upload a PDF file.");
      return;
    }

    setLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      
      // Clone the buffer for PDF.js analysis to prevent the original buffer 
      // from being detached if PDF.js transfers it to a worker.
      const pdfAnalysisBuffer = buffer.slice(0);
      
      // Get page count for metadata using the copy
      const pdf = await loadPDF(pdfAnalysisBuffer);
      
      // Generate cover image
      const coverImage = await generatePDFCover(pdf);
      
      const newBook: Book = {
        id: crypto.randomUUID(),
        title: file.name.replace('.pdf', ''),
        author: 'Unknown Author', // Default or could extract metadata later
        coverImage,
        addedAt: Date.now(),
        lastOpenedAt: Date.now(),
        lastReadPage: 1,
        totalPages: pdf.numPages,
        bookmarks: []
      };

      // Save the original buffer (which remains valid)
      await saveBook(newBook, buffer);
      await loadBooks();
    } catch (err) {
      console.error(err);
      alert(`Failed to load PDF: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (confirm("Delete this book?")) {
      await deleteBook(id);
      loadBooks();
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto min-h-screen">
      <header className="mb-12 text-center">
        <h1 className="text-5xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-300 mb-4 tracking-tight">
          Readmatic
        </h1>
        <p className="text-slate-400 text-lg">Your AI-Enhanced Graphic Novel Library</p>
      </header>

      {/* Upload Area */}
      <div 
        className={`
          mb-12 border-2 border-dashed rounded-2xl p-12 text-center transition-all duration-300
          ${dragActive ? 'border-indigo-500 bg-indigo-500/10' : 'border-slate-700 hover:border-slate-500 bg-slate-800/50'}
        `}
        onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragActive(true); }}
        onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragActive(false); }}
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onDrop={(e) => { 
          e.preventDefault(); 
          e.stopPropagation(); 
          setDragActive(false); 
          handleFileUpload(e.dataTransfer.files); 
        }}
      >
        <div className="flex flex-col items-center justify-center space-y-4">
          <div className="bg-slate-700 p-4 rounded-full">
            <Upload className="w-8 h-8 text-indigo-400" />
          </div>
          <div>
            <p className="text-xl font-medium text-slate-200">Drag & drop your PDF here</p>
            <p className="text-slate-500 mt-1">or click to browse</p>
          </div>
          <input 
            type="file" 
            accept="application/pdf"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            onChange={(e) => handleFileUpload(e.target.files)}
          />
        </div>
      </div>

      {/* Book Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        {books.map((book) => (
          <div 
            key={book.id}
            onClick={() => onSelectBook(book.id)}
            className="group relative bg-slate-800 rounded-xl overflow-hidden hover:shadow-2xl hover:shadow-indigo-500/20 transition-all duration-300 cursor-pointer border border-slate-700 hover:border-indigo-500/50 flex flex-col"
          >
            <div className="relative aspect-[2/3] bg-slate-700 overflow-hidden w-full">
               {book.coverImage ? (
                 <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
               ) : (
                 <div className="w-full h-full flex items-center justify-center">
                   <div className="absolute inset-0 opacity-10 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white to-transparent" />
                   <BookOpen className="w-12 h-12 text-slate-500 group-hover:scale-110 transition-transform duration-500" />
                 </div>
               )}
               
               {/* Progress bar overlay */}
               <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-slate-900/50 backdrop-blur-sm">
                 <div 
                   className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 shadow-[0_0_10px_rgba(99,102,241,0.5)]" 
                   style={{ width: `${(book.lastReadPage / book.totalPages) * 100}%` }}
                 />
               </div>
            </div>
            
            <div className="p-4 flex flex-col flex-1">
              <h3 className="text-base font-bold text-slate-100 truncate mb-1" title={book.title}>{book.title}</h3>
              <div className="flex justify-between items-end text-xs text-slate-400">
                <span>Pg {book.lastReadPage} of {book.totalPages}</span>
                <span className="font-mono">{Math.round((book.lastReadPage / book.totalPages) * 100)}%</span>
              </div>
              
              {/* Latest Bookmarks Display */}
              {book.bookmarks && book.bookmarks.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2 pt-3 border-t border-slate-700/50">
                   {book.bookmarks.slice(-3).sort((a,b) => a-b).map(pg => (
                     <button
                        key={pg}
                        onClick={(e) => { e.stopPropagation(); onSelectBook(book.id, pg); }}
                        className="flex items-center gap-1 bg-indigo-500/20 hover:bg-indigo-500/40 text-indigo-300 px-2 py-1 rounded text-[10px] font-bold transition-colors"
                        title={`Jump to Bookmark Page ${pg}`}
                     >
                        <Bookmark className="w-2.5 h-2.5 fill-current" />
                        <span>{pg}</span>
                     </button>
                   ))}
                   {book.bookmarks.length > 3 && (
                     <span className="text-[10px] text-slate-500 py-1">+{book.bookmarks.length - 3}</span>
                   )}
                </div>
              )}
            </div>

            <button 
              onClick={(e) => handleDelete(e, book.id)}
              className="absolute top-2 right-2 p-2 bg-black/60 backdrop-blur-md rounded-full text-white/70 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all hover:bg-black/80 z-10"
              title="Delete Book"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}

        {/* Empty State */}
        {!loading && books.length === 0 && (
          <div className="col-span-full text-center py-20 text-slate-500 bg-slate-800/30 rounded-2xl border border-dashed border-slate-700">
            <BookOpen className="w-12 h-12 mx-auto mb-4 opacity-20" />
            <p className="text-lg">No books added yet.</p>
            <p className="text-sm opacity-60">Upload a PDF to build your library.</p>
          </div>
        )}
      </div>
    </div>
  );
};