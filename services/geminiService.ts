
import { GoogleGenAI, Type, GenerateContentResponse } from "@google/genai";

/**
 * Compresses an image file before uploading to Gemini to reduce latency and bandwidth.
 * Scales to a max width of 1024px and applies JPEG compression.
 */
export const compressImage = async (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 1024;
        
        let width = img.width;
        let height = img.height;

        if (width > MAX_WIDTH) {
          const scaleSize = MAX_WIDTH / width;
          width = MAX_WIDTH;
          height = img.height * scaleSize;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error("Failed to get canvas context"));
        
        ctx.drawImage(img, 0, 0, width, height);
        
        // Quality 0.7 is the sweet spot for OCR clarity vs file size
        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
        // Return base64 without the prefix
        resolve(dataUrl.split(',')[1]);
      };
      img.onerror = () => reject(new Error("Failed to load image for compression"));
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
  });
};

/**
 * Scans a receipt image using Gemini AI and extracts structured transaction data.
 * @param base64Image The receipt image encoded in base64 (already compressed).
 * @returns Parsed JSON object containing receipt details.
 */
export const scanReceipt = async (base64Image: string): Promise<any> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  // Using gemini-3-flash-preview as the fastest multimodal model for extraction tasks
  const modelName = 'gemini-3-flash-preview';

  const prompt = `Extract receipt data into JSON. 
  Headers: Customer name, Default Date (YYYY-MM-DD), Expedition, Shipping cost, Kode Unik (KU).
  Identify if bank transfer (BRI/BCA) mentioned.
  Items: name, qty, price, and specific date if mentioned for that item (YYYY-MM-DD). 
  Return ONLY pure valid JSON.`;

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: modelName,
      contents: {
        parts: [
          { inlineData: { data: base64Image, mimeType: 'image/jpeg' } },
          { text: prompt }
        ]
      },
      config: {
        responseMimeType: "application/json",
        // Using thinkingBudget: 0 to force fastest response time for basic extraction
        thinkingConfig: { thinkingBudget: 0 },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            customerName: { type: Type.STRING },
            date: { type: Type.STRING },
            expedition: { type: Type.STRING },
            shippingCost: { type: Type.NUMBER },
            kodeUnik: { type: Type.NUMBER },
            briNominal: { type: Type.NUMBER },
            bcaNominal: { type: Type.NUMBER },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  itemName: { type: Type.STRING },
                  qty: { type: Type.NUMBER },
                  price: { type: Type.NUMBER },
                  date: { type: Type.STRING }
                },
                required: ["itemName", "qty", "price"]
              }
            }
          },
          required: ["customerName", "items"]
        }
      }
    });

    const text = response.text;
    if (!text) throw new Error("Empty response from AI");
    return JSON.parse(text);
  } catch (error) {
    console.error("Gemini Scan Error:", error);
    throw error;
  }
};
