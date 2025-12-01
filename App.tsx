import React, { useState } from 'react';
import { Library } from './components/Library';
import { Reader } from './components/Reader';

interface ReadingSession {
  id: string;
  page?: number;
}

const App: React.FC = () => {
  const [readingSession, setReadingSession] = useState<ReadingSession | null>(null);

  return (
    <div className="bg-slate-950 text-slate-100 min-h-screen font-sans selection:bg-indigo-500 selection:text-white">
      {readingSession ? (
        <Reader 
          bookId={readingSession.id} 
          initialPage={readingSession.page}
          onBack={() => setReadingSession(null)} 
        />
      ) : (
        <Library onSelectBook={(id, page) => setReadingSession({ id, page })} />
      )}
    </div>
  );
};

export default App;