import { GoogleGenAI, Type } from "@google/genai";
import { PageAnalysis } from "../types";

// Ensure API key is present
const apiKey = process.env.API_KEY || '';
const ai = new GoogleGenAI({ apiKey });

export const analyzePageContent = async (text: string): Promise<PageAnalysis> => {
  if (!text || text.trim().length < 10) {
    return {
      summary: "Not enough text to analyze.",
      facts: [],
      graphicNovelPrompt: "An abstract representation of an empty page."
    };
  }

  const model = "gemini-2.5-flash";
  const prompt = `
    Analyze the following text from a book page.
    1. Provide a very brief summary (max 2 sentences).
    2. Identify key people, places, historical events, or concepts. Provide 3 interesting facts or contextually relevant information from the outside world (e.g. historical context, scientific facts, or real-world trivia) related to them. Do not just summarize the text.
    3. Create a descriptive prompt for an AI image generator to create a graphic novel style illustration of this scene.

    Return the result as JSON.
    Text: "${text.substring(0, 5000)}" // Limit text length to avoid token issues
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            facts: { 
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            graphicNovelPrompt: { type: Type.STRING }
          },
          required: ["summary", "facts", "graphicNovelPrompt"]
        }
      }
    });

    const result = JSON.parse(response.text || '{}') as PageAnalysis;
    return result;
  } catch (error) {
    console.error("Analysis failed", error);
    throw error;
  }
};

export const generatePageImage = async (imagePrompt: string): Promise<string> => {
  const model = "gemini-2.5-flash-image"; // Using the flash-image model as requested for general image gen
  
  // Refine the prompt to ensure style consistency
  const finalPrompt = `Create a high-quality graphic novel style illustration. ${imagePrompt}. Vibrant colors, comic book shading.`;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: finalPrompt,
    });

    // Extract image from parts
    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData && part.inlineData.data) {
          return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        }
      }
    }
    throw new Error("No image generated");
  } catch (error) {
    console.error("Image generation failed", error);
    // Return a placeholder if generation fails to avoid breaking UI
    return `https://picsum.photos/800/600?blur=2`;
  }
};

export const explainSelection = async (selection: string, pageContext: string): Promise<string> => {
  const model = "gemini-2.5-flash";
  const prompt = `
    Context: "${pageContext.substring(0, 1000)}..."
    User Selection: "${selection}"
    
    Provide a "Key Passage Analysis" for the selected text. Explain its significance to the book's plot, character development, or underlying themes. Keep it concise (max 3 sentences).
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
    });
    return response.text || "Could not explain selection.";
  } catch (error) {
    return "Error explaining selection.";
  }
};