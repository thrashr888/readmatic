import React, { useState, useEffect, useRef } from 'react';
import { 
  getBookFile, 
  updateBookProgress, 
  getBooks, 
  getSettings, 
  saveSettings, 
  getPageAnalysis, 
  savePageAnalysis, 
  getPageImage, 
  savePageImage,
  togglePageBookmark
} from '../services/db';
import { loadPDF, renderPageToCanvas, extractPageText, PDFDocumentProxy } from '../services/pdfService';
import { analyzePageContent, generatePageImage, explainSelection } from '../services/geminiService';
import { ChevronLeft, ChevronRight, ArrowLeft, Sparkles, Image as ImageIcon, BookOpen, Search, X, Settings, Play, Square, AlignLeft, AlignJustify, Type, Bookmark, Monitor, Smartphone, Maximize } from 'lucide-react';
import { Book, PageAnalysis, ReaderSettings, Theme } from '../types';
import ReactMarkdown from 'react-markdown';

interface ReaderProps {
  bookId: string;
  initialPage?: number;
  onBack: () => void;
}

const themeStyles = {
  dark: {
    bg: 'bg-slate-950',
    text: 'text-slate-200',
    panel: 'bg-slate-900',
    border: 'border-slate-800',
    accent: 'text-indigo-400',
    icon: 'text-slate-400',
    pdfFilter: 'invert(0.9) hue-rotate(180deg)',
    prose: 'prose-invert',
    selection: 'selection:bg-indigo-500/50 selection:text-white'
  },
  light: {
    bg: 'bg-stone-50',
    text: 'text-gray-900',
    panel: 'bg-white',
    border: 'border-gray-200',
    accent: 'text-blue-600',
    icon: 'text-gray-500',
    pdfFilter: 'none',
    prose: 'prose-stone',
    selection: 'selection:bg-blue-200 selection:text-blue-900'
  },
  sepia: {
    bg: 'bg-[#f4ecd8]',
    text: 'text-[#433422]',
    panel: 'bg-[#eaddc5]',
    border: 'border-[#d3c4a8]',
    accent: 'text-[#8c6b4a]',
    icon: 'text-[#8c6b4a]',
    pdfFilter: 'sepia(0.3)',
    prose: 'prose-stone',
    selection: 'selection:bg-[#d3c4a8] selection:text-[#433422]'
  }
};

const defaultSettings: ReaderSettings = {
  theme: 'dark',
  fontSize: 'medium',
  textAlign: 'left',
  zoomMode: 'fit-width'
};

export const Reader: React.FC<ReaderProps> = ({ bookId, initialPage, onBack }) => {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageText, setPageText] = useState('');
  const [loading, setLoading] = useState(true);
  
  // Settings & TTS
  const [settings, setSettings] = useState<ReaderSettings>(defaultSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  
  // Jump to page
  const [showJumpInput, setShowJumpInput] = useState(false);
  const [jumpPageNum, setJumpPageNum] = useState('');

  // AI State
  const [analysis, setAnalysis] = useState<PageAnalysis | null>(null);
  const [graphicUrl, setGraphicUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  
  // Selection
  const [selectedText, setSelectedText] = useState('');
  const [selectionExplanation, setSelectionExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);

  // Tabs: 'visual' | 'text' | 'analysis' | 'bookmarks'
  const [activeTab, setActiveTab] = useState<'visual' | 'text' | 'analysis' | 'bookmarks'>('visual');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);

  // Initialize
  useEffect(() => {
    const init = async () => {
      try {
        // Load settings first
        const savedSettings = await getSettings();
        if (savedSettings) {
          setSettings({ ...defaultSettings, ...savedSettings });
        }

        const books = await getBooks();
        const foundBook = books.find(b => b.id === bookId);
        if (foundBook) {
          setBook(foundBook);
          // Prefer initialPage prop if passed (from bookmark), else lastReadPage
          setCurrentPage(initialPage || foundBook.lastReadPage);
        }

        const buffer = await getBookFile(bookId);
        if (buffer) {
          const loadedPdf = await loadPDF(buffer);
          setPdfDoc(loadedPdf);
        }
      } catch (e) {
        console.error("Error loading book:", e);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [bookId, initialPage]);

  // Persist settings whenever they change
  useEffect(() => {
    if (!loading) {
      saveSettings(settings);
    }
  }, [settings, loading]);

  // Clean up speech on unmount
  useEffect(() => {
    return () => {
      window.speechSynthesis.cancel();
    };
  }, []);

  // Render Page
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;

    // Stop speaking when changing pages
    window.speechSynthesis.cancel();
    setIsSpeaking(false);

    const render = async () => {
      try {
        const page = await pdfDoc.getPage(currentPage);
        
        // Calculate scale
        let scale = 1.0;
        const viewportStandard = page.getViewport({ scale: 1 });
        
        if (settings.zoomMode === '100%') {
            scale = 1.0;
        } else if (canvasContainerRef.current) {
            // Subtract padding (approx 64px total for p-8)
            const availableWidth = canvasContainerRef.current.clientWidth - 64;
            const availableHeight = canvasContainerRef.current.clientHeight - 64;
            
            if (settings.zoomMode === 'fit-width') {
               if (availableWidth > 0) {
                 scale = availableWidth / viewportStandard.width;
               }
            } else if (settings.zoomMode === 'fit-page') {
               if (availableWidth > 0 && availableHeight > 0) {
                 const scaleW = availableWidth / viewportStandard.width;
                 const scaleH = availableHeight / viewportStandard.height;
                 // Fit entirely within the container
                 scale = Math.min(scaleW, scaleH);
               }
            }
        }

        // Render PDF
        await renderPageToCanvas(page, canvasRef.current!, scale);
        
        // Extract Text
        const text = await extractPageText(page);
        setPageText(text);

        // Reset AI states & Check Cache
        setAnalysis(null);
        setGraphicUrl(null);
        setSelectionExplanation(null);
        setSelectedText('');
        
        // Check DB for existing analysis
        const cachedAnalysis = await getPageAnalysis(bookId, currentPage);
        if (cachedAnalysis) {
          setAnalysis(cachedAnalysis);
        }

        // Check DB for existing image
        const cachedImage = await getPageImage(bookId, currentPage);
        if (cachedImage) {
          setGraphicUrl(cachedImage.url);
        }

        // Save Progress
        updateBookProgress(bookId, currentPage);
      } catch (e) {
        console.error("Render error", e);
      }
    };

    render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfDoc, currentPage, settings.zoomMode]); // Re-render when zoom changes

  // Debounced AI Trigger
  useEffect(() => {
    if (!pageText) return;

    const timer = setTimeout(() => {
      // Pass currentPage to ensure we handle the correct page in async flow
      runAI(pageText, currentPage);
    }, 250);

    return () => clearTimeout(timer);
  }, [pageText, currentPage]);

  const runAI = async (text: string, pageNum: number) => {
    if (!text) return;

    // 1. Analyze Text (if not already loaded from cache)
    let currentAnalysis = await getPageAnalysis(bookId, pageNum);

    if (!currentAnalysis) {
      setAnalyzing(true);
      try {
        currentAnalysis = {
          ...(await analyzePageContent(text)),
          bookId,
          page: pageNum
        };
        
        // Only update if we are still on the same page
        if (pageNum === currentPage) {
          setAnalysis(currentAnalysis);
        }
        // Save to DB
        await savePageAnalysis(currentAnalysis);
      } catch (e) {
        console.error("AI Analysis failed", e);
      } finally {
        if (pageNum === currentPage) setAnalyzing(false);
      }
    }

    // 2. Generate Image (if not already loaded from cache)
    const cachedImage = await getPageImage(bookId, pageNum);
    
    if (!cachedImage && currentAnalysis && currentAnalysis.graphicNovelPrompt) {
      setGeneratingImage(true);
      try {
        const url = await generatePageImage(currentAnalysis.graphicNovelPrompt);
        
        if (pageNum === currentPage) {
          setGraphicUrl(url);
        }
        
        await savePageImage({
          bookId,
          page: pageNum,
          url
        });
      } catch (e) {
        console.error("Image generation failed", e);
      } finally {
        if (pageNum === currentPage) setGeneratingImage(false);
      }
    }
  };

  const handlePrev = () => setCurrentPage(p => Math.max(1, p - 1));
  const handleNext = () => pdfDoc && setCurrentPage(p => Math.min(pdfDoc.numPages, p + 1));

  const handleJumpToPage = (e: React.FormEvent) => {
    e.preventDefault();
    const page = parseInt(jumpPageNum);
    if (!isNaN(page) && pdfDoc) {
      const target = Math.max(1, Math.min(page, pdfDoc.numPages));
      setCurrentPage(target);
      setShowJumpInput(false);
      setJumpPageNum('');
    }
  };

  const handleBookmarkToggle = async () => {
    if (!book) return;
    try {
      const newBookmarks = await togglePageBookmark(book.id, currentPage);
      setBook(prev => prev ? { ...prev, bookmarks: newBookmarks } : null);
    } catch (e) {
      console.error("Failed to toggle bookmark", e);
    }
  };

  const handleSelection = async () => {
    const selection = window.getSelection()?.toString();
    if (selection && selection.length > 2) {
      setSelectedText(selection);
      setExplaining(true);
      try {
        const explanation = await explainSelection(selection, pageText);
        setSelectionExplanation(explanation);
      } finally {
        setExplaining(false);
      }
    }
  };

  const toggleSpeech = () => {
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    } else {
      if (!pageText) return;
      const utterance = new SpeechSynthesisUtterance(pageText);
      utterance.onend = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
      setIsSpeaking(true);
    }
  };

  const currentStyle = themeStyles[settings.theme];
  const fontSizeClass = {
    small: 'text-sm',
    medium: 'text-base',
    large: 'text-lg leading-loose'
  }[settings.fontSize];

  const isBookmarked = (book?.bookmarks || []).includes(currentPage);

  if (loading) return <div className="h-screen flex items-center justify-center text-slate-400">Loading Book...</div>;

  return (
    <div className={`h-screen flex flex-col ${currentStyle.bg} ${currentStyle.text} overflow-hidden transition-colors duration-300`}>
      {/* Top Bar - Increased Z-Index to 50 */}
      <div className={`h-16 border-b ${currentStyle.border} flex items-center justify-between px-6 backdrop-blur-sm z-50 relative`}>
        <div className="flex items-center space-x-4">
          <button onClick={onBack} className={`p-2 rounded-full hover:opacity-80 transition-colors ${currentStyle.icon}`}>
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="font-semibold text-lg truncate max-w-xs">{book?.title}</h2>
        </div>
        <div className="flex items-center space-x-4">
          
          <button 
            onClick={handleBookmarkToggle}
            className={`p-2 rounded-full transition-colors ${isBookmarked ? currentStyle.accent : currentStyle.icon} hover:bg-black/5`}
            title={isBookmarked ? "Remove Bookmark" : "Add Bookmark"}
          >
             <Bookmark className={`w-5 h-5 ${isBookmarked ? 'fill-current' : ''}`} />
          </button>

          <button 
            onClick={toggleSpeech}
            className={`p-2 rounded-full transition-colors ${isSpeaking ? 'text-red-500 bg-red-500/10' : currentStyle.icon} hover:bg-black/5`}
            title="Read to Me"
          >
            {isSpeaking ? <Square className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5" />}
          </button>

          <div className="relative">
            <button 
              onClick={() => setShowSettings(!showSettings)}
              className={`p-2 rounded-full hover:bg-black/5 transition-colors ${currentStyle.icon} ${showSettings ? currentStyle.accent : ''}`}
            >
              <Settings className="w-5 h-5" />
            </button>
            
            {showSettings && (
              <div className={`absolute right-0 top-full mt-2 w-64 p-4 rounded-xl shadow-xl border ${currentStyle.border} ${currentStyle.panel} z-50`}>
                <div className="space-y-4">
                  {/* Theme */}
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider mb-2 block opacity-70`}>Theme</span>
                    <div className="flex gap-2">
                      {(['light', 'dark', 'sepia'] as Theme[]).map(t => (
                        <button
                          key={t}
                          onClick={() => setSettings(s => ({ ...s, theme: t }))}
                          className={`w-8 h-8 rounded-full border ${t === settings.theme ? 'ring-2 ring-offset-2 ring-indigo-500' : 'border-transparent'} ${
                            t === 'light' ? 'bg-white border-gray-300' : t === 'dark' ? 'bg-slate-900' : 'bg-[#f4ecd8]'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  
                  {/* Zoom Modes */}
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider mb-2 block opacity-70`}>Zoom</span>
                    <div className="flex gap-2 bg-black/5 rounded-lg p-1">
                      <button 
                        onClick={() => setSettings(s => ({ ...s, zoomMode: 'fit-page' }))} 
                        className={`flex-1 py-2 flex justify-center rounded transition-all ${settings.zoomMode === 'fit-page' ? 'bg-white shadow text-black' : 'text-slate-500 hover:text-slate-700'}`}
                        title="Fit to Page"
                      >
                        <Smartphone className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => setSettings(s => ({ ...s, zoomMode: 'fit-width' }))} 
                        className={`flex-1 py-2 flex justify-center rounded transition-all ${settings.zoomMode === 'fit-width' ? 'bg-white shadow text-black' : 'text-slate-500 hover:text-slate-700'}`}
                        title="Fit to Width"
                      >
                        <Monitor className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => setSettings(s => ({ ...s, zoomMode: '100%' }))} 
                        className={`flex-1 py-2 flex justify-center rounded transition-all ${settings.zoomMode === '100%' ? 'bg-white shadow text-black' : 'text-slate-500 hover:text-slate-700'}`}
                        title="Original Size (100%)"
                      >
                        <Maximize className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Font Size */}
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider mb-2 block opacity-70`}>Size</span>
                    <div className="flex gap-2 bg-black/5 rounded-lg p-1">
                      <button onClick={() => setSettings(s => ({ ...s, fontSize: 'small' }))} className={`flex-1 py-1 rounded text-xs ${settings.fontSize === 'small' ? 'bg-white shadow text-black' : ''}`}>A</button>
                      <button onClick={() => setSettings(s => ({ ...s, fontSize: 'medium' }))} className={`flex-1 py-1 rounded text-sm ${settings.fontSize === 'medium' ? 'bg-white shadow text-black' : ''}`}>A</button>
                      <button onClick={() => setSettings(s => ({ ...s, fontSize: 'large' }))} className={`flex-1 py-1 rounded text-base ${settings.fontSize === 'large' ? 'bg-white shadow text-black' : ''}`}>A</button>
                    </div>
                  </div>

                  {/* Alignment */}
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider mb-2 block opacity-70`}>Align</span>
                    <div className="flex gap-2 bg-black/5 rounded-lg p-1">
                      <button onClick={() => setSettings(s => ({ ...s, textAlign: 'left' }))} className={`flex-1 py-1 flex justify-center rounded ${settings.textAlign === 'left' ? 'bg-white shadow text-black' : ''}`}><AlignLeft className="w-4 h-4" /></button>
                      <button onClick={() => setSettings(s => ({ ...s, textAlign: 'justify' }))} className={`flex-1 py-1 flex justify-center rounded ${settings.textAlign === 'justify' ? 'bg-white shadow text-black' : ''}`}><AlignJustify className="w-4 h-4" /></button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
          
          <div className="relative border-l pl-4 border-slate-700/20">
            <button 
              onClick={() => {
                setShowJumpInput(!showJumpInput);
                setJumpPageNum('');
              }}
              className={`text-sm ${currentStyle.icon} hover:text-indigo-500 transition-colors font-medium`}
            >
              Page {currentPage} of {pdfDoc?.numPages}
            </button>
            
            {showJumpInput && (
              <div className={`absolute right-0 top-full mt-3 w-48 p-3 rounded-xl shadow-xl border ${currentStyle.border} ${currentStyle.panel} z-50`}>
                <p className={`text-xs font-bold uppercase tracking-wider mb-2 opacity-70`}>Jump to Page</p>
                <form onSubmit={handleJumpToPage} className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    max={pdfDoc?.numPages}
                    value={jumpPageNum}
                    onChange={(e) => setJumpPageNum(e.target.value)}
                    placeholder="#"
                    className={`w-full px-3 py-1.5 text-sm rounded-lg border ${currentStyle.border} bg-transparent outline-none focus:ring-2 focus:ring-indigo-500`}
                    autoFocus
                  />
                  <button 
                    type="submit" 
                    className="px-3 py-1.5 bg-indigo-500 text-white text-xs font-bold rounded-lg hover:bg-indigo-600 transition-colors"
                  >
                    GO
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Main Content Area */}
        <div className="flex-1 flex flex-col relative">
           {/* PDF Canvas Container */}
           <div 
             ref={canvasContainerRef}
             className={`flex-1 overflow-auto flex items-center justify-center p-8 transition-all duration-300 ${activeTab !== 'visual' ? 'hidden md:flex' : ''}`}
           >
             <div className={`relative shadow-2xl transition-all duration-300 ${settings.zoomMode === 'fit-page' ? 'h-full flex items-center' : ''}`}>
               <canvas 
                 ref={canvasRef} 
                 className="block border bg-white" 
                 style={{ filter: settings.theme !== 'light' ? currentStyle.pdfFilter : 'none', borderColor: settings.theme === 'sepia' ? '#d3c4a8' : '#334155' }} 
               />
             </div>
           </div>

           {/* Text View (When activeTab is text, replace canvas on mobile) */}
           {activeTab === 'text' && (
             <div 
               className={`flex-1 overflow-auto p-6 md:hidden ${currentStyle.bg} ${currentStyle.selection}`} 
               onMouseUp={handleSelection}
             >
                <div className={`prose max-w-none ${currentStyle.prose} ${fontSizeClass} ${settings.textAlign === 'justify' ? 'text-justify' : 'text-left'}`}>
                  <p className="whitespace-pre-wrap">{pageText}</p>
                </div>
             </div>
           )}
           
           {/* Navigation Fab */}
           <div className={`absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center space-x-4 ${currentStyle.panel} border ${currentStyle.border} p-2 rounded-full shadow-xl z-20`}>
             <button onClick={handlePrev} disabled={currentPage <= 1} className="p-3 hover:bg-black/10 rounded-full disabled:opacity-30 transition-colors">
               <ChevronLeft className="w-6 h-6" />
             </button>
             <span className="w-px h-6 bg-slate-500/20"></span>
             <button onClick={handleNext} disabled={!pdfDoc || currentPage >= pdfDoc.numPages} className="p-3 hover:bg-black/10 rounded-full disabled:opacity-30 transition-colors">
               <ChevronRight className="w-6 h-6" />
             </button>
           </div>
        </div>

        {/* Right Sidebar - The AI Companion */}
        <div className={`w-full md:w-[450px] ${currentStyle.panel} border-l ${currentStyle.border} flex flex-col shadow-2xl z-30 transition-colors duration-300`}>
          
          {/* Tabs */}
          <div className={`flex border-b ${currentStyle.border}`}>
            <button 
              onClick={() => setActiveTab('visual')}
              className={`flex-1 py-4 text-xs lg:text-sm font-medium flex flex-col lg:flex-row items-center justify-center gap-2 transition-colors ${activeTab === 'visual' ? `${currentStyle.accent} border-b-2 border-current bg-black/5` : `${currentStyle.icon} hover:opacity-100 opacity-60`}`}
            >
              <ImageIcon className="w-4 h-4" />
              <span>Visuals</span>
            </button>
            <button 
              onClick={() => setActiveTab('analysis')}
              className={`flex-1 py-4 text-xs lg:text-sm font-medium flex flex-col lg:flex-row items-center justify-center gap-2 transition-colors ${activeTab === 'analysis' ? `${currentStyle.accent} border-b-2 border-current bg-black/5` : `${currentStyle.icon} hover:opacity-100 opacity-60`}`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Insight</span>
            </button>
            <button 
              onClick={() => setActiveTab('text')}
              className={`flex-1 py-4 text-xs lg:text-sm font-medium flex flex-col lg:flex-row items-center justify-center gap-2 transition-colors ${activeTab === 'text' ? `${currentStyle.accent} border-b-2 border-current bg-black/5` : `${currentStyle.icon} hover:opacity-100 opacity-60`}`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Text</span>
            </button>
            <button 
              onClick={() => setActiveTab('bookmarks')}
              className={`flex-1 py-4 text-xs lg:text-sm font-medium flex flex-col lg:flex-row items-center justify-center gap-2 transition-colors ${activeTab === 'bookmarks' ? `${currentStyle.accent} border-b-2 border-current bg-black/5` : `${currentStyle.icon} hover:opacity-100 opacity-60`}`}
            >
              <Bookmark className="w-4 h-4" />
              <span>Marks</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            
            {/* 1. VISUAL TAB */}
            {activeTab === 'visual' && (
              <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
                <div className={`relative aspect-square w-full rounded-xl overflow-hidden ${settings.theme === 'light' ? 'bg-gray-100' : 'bg-black/20'} border ${currentStyle.border} group`}>
                  {generatingImage ? (
                    <div className={`absolute inset-0 flex flex-col items-center justify-center ${currentStyle.accent}`}>
                      <div className="w-12 h-12 border-4 border-current border-t-transparent rounded-full animate-spin mb-4" />
                      <span className="text-sm font-medium animate-pulse">Illustrating scene...</span>
                    </div>
                  ) : graphicUrl ? (
                    <>
                      <img src={graphicUrl} alt="AI Generated Scene" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-80" />
                      <div className="absolute bottom-4 left-4 right-4">
                        <span className="inline-block px-2 py-1 bg-indigo-500 text-white text-xs font-bold uppercase tracking-wider rounded-sm mb-2">Graphic Novel Mode</span>
                        <p className="text-white text-sm line-clamp-3 italic opacity-90">{analysis?.summary}</p>
                      </div>
                    </>
                  ) : (
                    <div className={`flex items-center justify-center h-full ${currentStyle.icon} opacity-50`}>
                      <ImageIcon className="w-12 h-12" />
                    </div>
                  )}
                </div>

                {analysis && (
                   <div className={`rounded-xl p-5 border ${currentStyle.border} bg-black/5`}>
                     <h3 className={`${currentStyle.accent} font-semibold mb-2 flex items-center gap-2`}>
                       <Sparkles className="w-4 h-4" /> Scene Summary
                     </h3>
                     <p className={`text-sm leading-relaxed opacity-80`}>{analysis.summary}</p>
                   </div>
                )}
              </div>
            )}

            {/* 2. INSIGHT TAB */}
            {activeTab === 'analysis' && (
              <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
                {analyzing ? (
                   <div className="flex items-center justify-center py-12">
                      <div className={`w-8 h-8 border-2 ${currentStyle.border} border-t-indigo-400 rounded-full animate-spin`} />
                   </div>
                ) : analysis ? (
                  <>
                    <div>
                      <h3 className={`text-sm font-bold opacity-50 uppercase tracking-wider mb-4`}>Context & Trivia</h3>
                      <div className="space-y-3">
                        {analysis.facts.map((fact, idx) => (
                          <div key={idx} className={`border ${currentStyle.border} p-4 rounded-lg hover:bg-black/5 transition-colors`}>
                            <div className="flex gap-3">
                              <span className={`${currentStyle.accent} font-bold font-mono text-lg opacity-50`}>0{idx+1}</span>
                              <p className={`text-sm opacity-90`}>{fact}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className={`text-center py-10 opacity-50`}>No analysis available.</div>
                )}
              </div>
            )}

            {/* 3. TEXT TAB (For Selection) */}
            {activeTab === 'text' && (
               <div className="animate-in fade-in slide-in-from-right-4 duration-300 h-full flex flex-col">
                  <div className={`border ${currentStyle.border} bg-blue-500/10 p-4 rounded-lg mb-4 flex items-start gap-3`}>
                    <Search className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className={`text-blue-500 font-medium text-sm`}>Key Passage Analysis</p>
                      <p className={`opacity-70 text-xs mt-1`}>Highlight any sentence to uncover its significance to the plot or themes.</p>
                    </div>
                  </div>

                  <div 
                    className={`flex-1 overflow-y-auto ${currentStyle.prose} ${fontSizeClass} ${settings.textAlign === 'justify' ? 'text-justify' : 'text-left'} ${currentStyle.selection}`}
                    onMouseUp={handleSelection}
                  >
                    {pageText || "No text found on this page."}
                  </div>
               </div>
            )}

            {/* 4. BOOKMARKS TAB */}
            {activeTab === 'bookmarks' && (
              <div className="animate-in fade-in slide-in-from-right-4 duration-300">
                 <div className="space-y-3">
                    <h3 className={`text-sm font-bold opacity-50 uppercase tracking-wider mb-4`}>Saved Pages</h3>
                    {(!book?.bookmarks || book.bookmarks.length === 0) ? (
                      <div className="text-center py-10 opacity-50 border border-dashed rounded-lg border-current">
                        <Bookmark className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        <p className="text-sm">No bookmarks yet.</p>
                        <p className="text-xs mt-1">Tap the bookmark icon in the header to save a page.</p>
                      </div>
                    ) : (
                      book.bookmarks.map((pageNum) => (
                        <button
                          key={pageNum}
                          onClick={() => setCurrentPage(pageNum)}
                          className={`w-full text-left p-4 rounded-lg border ${currentStyle.border} hover:bg-black/5 transition-all flex justify-between items-center group`}
                        >
                          <div className="flex items-center gap-3">
                            <Bookmark className={`w-4 h-4 ${currentStyle.accent} fill-current`} />
                            <span className="font-medium">Page {pageNum}</span>
                          </div>
                          <span className={`text-xs opacity-50 group-hover:opacity-100 transition-opacity`}>Jump to page &rarr;</span>
                        </button>
                      ))
                    )}
                 </div>
              </div>
            )}
          </div>
          
          {/* Explanation Overlay (Sticky Bottom of sidebar) */}
          {selectedText && (
            <div className={`border-t ${currentStyle.border} ${currentStyle.panel} p-4 animate-in slide-in-from-bottom-10 shadow-[0_-10px_40px_-15px_rgba(0,0,0,0.5)] z-40`}>
              <div className="flex justify-between items-start mb-2">
                <h4 className={`text-xs font-bold ${currentStyle.accent} uppercase tracking-widest`}>Key Passage Analysis</h4>
                <button onClick={() => setSelectedText('')} className={`${currentStyle.icon} hover:opacity-100`}><X className="w-4 h-4" /></button>
              </div>
              
              <div className={`mb-3 p-2 rounded border ${currentStyle.border} bg-black/5`}>
                <p className={`text-xs italic opacity-70 line-clamp-2`}>"{selectedText}"</p>
              </div>

              {explaining ? (
                <div className={`flex items-center gap-2 text-sm opacity-70`}>
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  Analyzing significance...
                </div>
              ) : (
                <div className={`text-sm ${currentStyle.text} ${currentStyle.prose} prose-sm max-w-none`}>
                  <ReactMarkdown>{selectionExplanation || ""}</ReactMarkdown>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};