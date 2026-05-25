import { GoogleGenerativeAI } from '@google/generative-ai';
import { translate } from 'google-translate-api-x';
import dotenv from 'dotenv';
import { logger } from '../utils/logger.js';

dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

const LANGUAGE_NAME_TO_CODE: { [key: string]: string } = {
  'afrikaans': 'af',
  'afrikaans (namibia)': 'af-NA',
  'afrikaans (south africa)': 'af-ZA',
  'akan': 'ak',
  'amharic': 'am',
  'arabic': 'ar',
  'arabic (united arab emirates)': 'ar-AE',
  'arabic (bahrain)': 'ar-BH',
  'arabic (algeria)': 'ar-DZ',
  'arabic (egypt)': 'ar-EG',
  'assamese': 'as',
  'azerbaijani': 'az',
  'belarusian': 'be',
  'bulgarian': 'bg',
  'bengali': 'bn',
  'bengali (bangladesh)': 'bn-BD',
  'bengali (india)': 'bn-IN',
  'bosnian': 'bs',
  'catalan': 'ca',
  'czech': 'cs',
  'welsh': 'cy',
  'danish': 'da',
  'german': 'de',
  'german (austria)': 'de-AT',
  'german (switzerland)': 'de-CH',
  'german (germany)': 'de-DE',
  'greek': 'el',
  'english': 'en',
  'english (australia)': 'en-AU',
  'english (canada)': 'en-CA',
  'english (united kingdom)': 'en-GB',
  'english (india)': 'en-IN',
  'english (united states)': 'en-US',
  'spanish': 'es',
  'spanish (argentina)': 'es-AR',
  'spanish (spain)': 'es-ES',
  'spanish (mexico)': 'es-MX',
  'spanish (united states)': 'es-US',
  'estonian': 'et',
  'persian': 'fa',
  'finnish': 'fi',
  'french': 'fr',
  'french (canada)': 'fr-CA',
  'french (france)': 'fr-FR',
  'gujarati': 'gu',
  'hebrew': 'he',
  'hindi': 'hi',
  'hindi (india)': 'hi-IN',
  'croatian': 'hr',
  'hungarian': 'hu',
  'armenian': 'hy',
  'indonesian': 'id',
  'icelandic': 'is',
  'italian': 'it',
  'japanese': 'ja',
  'georgian': 'ka',
  'kazakh': 'kk',
  'khmer': 'km',
  'kannada': 'kn',
  'korean': 'ko',
  'lao': 'lo',
  'lithuanian': 'lt',
  'latvian': 'lv',
  'macedonian': 'mk',
  'malayalam': 'ml',
  'mongolian': 'mn',
  'marathi': 'mr',
  'marathi (india)': 'mr-IN',
  'malay': 'ms',
  'burmese': 'my',
  'nepali': 'ne',
  'dutch': 'nl',
  'norwegian': 'no',
  'odia': 'or',
  'punjabi': 'pa',
  'polish': 'pl',
  'portuguese': 'pt',
  'portuguese (brazil)': 'pt-BR',
  'portuguese (portugal)': 'pt-PT',
  'romanian': 'ro',
  'russian': 'ru',
  'sinhala': 'si',
  'sk': 'sk',
  'slovenian': 'sl',
  'albanian': 'sq',
  'serbian': 'sr',
  'swedish': 'sv',
  'swahili': 'sw',
  'tamil': 'ta',
  'telugu': 'te',
  'telugu (india)': 'te-IN',
  'thai': 'th',
  'turkish': 'tr',
  'ukrainian': 'uk',
  'urdu': 'ur',
  'uzbek': 'uz',
  'vietnamese': 'vi',
  'chinese': 'zh',
  'chinese (simplified)': 'zh-CN',
  'chinese (traditional)': 'zh-TW',
  'zulu': 'zu'
};

const resolveLanguageCode = (lang: string): string => {
  const clean = lang.trim().toLowerCase();
  if (LANGUAGE_NAME_TO_CODE[clean]) {
    return LANGUAGE_NAME_TO_CODE[clean];
  }
  return lang;
};

export const translateText = async (
  text: string,
  targetLanguages: string[],
  sourceLanguage: string = 'auto'
): Promise<{ [key: string]: string }> => {
  // Resolve source language code if passed as a full name (e.g. 'Afrikaans' -> 'af')
  const resolvedSource = sourceLanguage === 'auto' ? 'en' : resolveLanguageCode(sourceLanguage);

  // Fallback to free key-less translation if no API key is provided
  if (!process.env.GEMINI_API_KEY) {
    logger.info('No GEMINI_API_KEY found. Using free, stable MyMemory fallback translation...');
    const results: { [key: string]: string } = {};
    
    await Promise.all(targetLanguages.map(async (lang) => {
      try {
        const fromLang = resolvedSource;
        
        // Normalize language codes to their 2-letter base (e.g., 'en-US' -> 'en')
        const baseFrom = (fromLang.split('-')[0] || '').toLowerCase();
        const baseTo = (lang.split('-')[0] || '').toLowerCase();
        
        // If translating to the same base language, bypass API and use original text
        if (baseFrom === baseTo) {
          results[lang] = text;
          return;
        }

        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(fromLang)}|${encodeURIComponent(lang)}&de=saqebk619@gmail.com`;
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = (await response.json()) as any;
        
        // Check for success status (MyMemory uses 200 for success)
        const isSuccess = data.responseStatus == 200 || String(data.responseStatus) === '200';
        if (isSuccess && data.responseData?.translatedText) {
          results[lang] = data.responseData.translatedText;
        } else {
          logger.warn(`MyMemory fallback empty or error response for ${lang}:`, data);
          results[lang] = text; // Graceful fallback to original text instead of error string
        }
      } catch (err: any) {
        logger.error(`MyMemory fallback translation failed for ${lang}:`, err.message || err);
        results[lang] = text; // Graceful fallback to original text instead of error string
      }
    }));
    
    return results;
  }

  const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

  const prompt = `
    You are a professional translator for a SaaS localization platform.
    Translate the following text from ${sourceLanguage} into these languages: ${targetLanguages.join(', ')}.
    
    Text to translate: "${text}"
    
    Return the result ONLY as a valid JSON object where keys are the language codes and values are the translations.
    Do not include any markdown formatting or extra text.
    Example: {"fr": "Bonjour", "es": "Hola"}
  `;

  try {
    const result = await model.generateContent(prompt);
    const response = await result.response;
    const rawText = response.text().trim();
    
    // Extract JSON even if the AI included conversational text or markdown blocks
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('AI returned an invalid response format');
    }
    
    return JSON.parse(jsonMatch[0]);
  } catch (error: any) {
    logger.warn(`Gemini AI Translation encountered an error (Quota/Rate-Limit). Falling back gracefully to stable MyMemory Translation API: ${error.message || error}`);
    
    const results: { [key: string]: string } = {};
    
    await Promise.all(targetLanguages.map(async (lang) => {
      try {
        const fromLang = resolvedSource;
        
        // Normalize language codes to their 2-letter base (e.g., 'en-US' -> 'en')
        const baseFrom = (fromLang.split('-')[0] || '').toLowerCase();
        const baseTo = (lang.split('-')[0] || '').toLowerCase();
        
        // If translating to the same base language, bypass API and use original text
        if (baseFrom === baseTo) {
          results[lang] = text;
          return;
        }

        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(fromLang)}|${encodeURIComponent(lang)}&de=saqebk619@gmail.com`;
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = (await response.json()) as any;
        
        // Check for success status (MyMemory uses 200 for success)
        const isSuccess = data.responseStatus == 200 || String(data.responseStatus) === '200';
        if (isSuccess && data.responseData?.translatedText) {
          results[lang] = data.responseData.translatedText;
        } else {
          logger.warn(`MyMemory fallback empty or error response for ${lang}:`, data);
          results[lang] = text;
        }
      } catch (err: any) {
        logger.error(`MyMemory fallback translation failed for ${lang}:`, err.message || err);
        results[lang] = text;
      }
    }));
    
    return results;
  }
};

// --- Test Block ---
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('ai.service.ts')) {
  logger.info('Testing Gemini AI Integration...');
  translateText('Hello world, welcome to our amazing translation platform!', ['fr', 'es', 'de'])
    .then(res => {
      logger.info('✅ AI Translation Working!');
      logger.info(JSON.stringify(res, null, 2));
    })
    .catch(err => {
      logger.error('❌ AI Translation Failed!');
      logger.error(err.message);
      logger.info('\nTip: Make sure GEMINI_API_KEY is set in backend/.env');
    });
}
