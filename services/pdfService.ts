import * as pdfjsLib from 'pdfjs-dist';

// Define the worker source
// Using the mjs module worker for version 5.4.449 to match the API version in index.html
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.449/build/pdf.worker.min.mjs';

export interface PDFDocumentProxy {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PDFPageProxy>;
}

export interface PDFPageProxy {
  render: (params: any) => any;
  getViewport: (params: any) => any;
  getTextContent: () => Promise<any>;
}

export const loadPDF = async (data: ArrayBuffer): Promise<PDFDocumentProxy> => {
  const loadingTask = pdfjsLib.getDocument(data);
  return loadingTask.promise;
};

export const renderPageToCanvas = async (
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale = 1.5
) => {
  const viewport = page.getViewport({ scale });
  canvas.height = viewport.height;
  canvas.width = viewport.width;

  const context = canvas.getContext('2d');
  if (!context) throw new Error("Canvas context not found");

  const renderContext = {
    canvasContext: context,
    viewport: viewport,
  };

  await page.render(renderContext).promise;
};

export const extractPageText = async (page: PDFPageProxy): Promise<string> => {
  const textContent = await page.getTextContent();
  // Filter for items that actually contain text strings (TextItem vs TextMarkedContent)
  return textContent.items
    .filter((item: any) => 'str' in item)
    .map((item: any) => item.str)
    .join(' ');
};

export const generatePDFCover = async (pdf: PDFDocumentProxy): Promise<string> => {
  try {
    const page = await pdf.getPage(1);
    const canvas = document.createElement('canvas');
    // Calculate scale to fit a reasonable thumbnail width (e.g. 300px)
    const viewportRaw = page.getViewport({ scale: 1 });
    const scale = 300 / viewportRaw.width;
    const viewport = page.getViewport({ scale });
    
    canvas.height = viewport.height;
    canvas.width = viewport.width;

    const context = canvas.getContext('2d');
    if (!context) throw new Error("Canvas context not found");

    await page.render({
      canvasContext: context,
      viewport: viewport,
    }).promise;
    
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch (e) {
    console.warn("Failed to generate cover", e);
    return "";
  }
};
