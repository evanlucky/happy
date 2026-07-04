/**
 * Gemini Constants
 * 
 * Centralized constants for Gemini integration including environment variable names
 * and default values.
 */

import { trimIdent } from '@/utils/trimIdent';

/** Environment variable name for Gemini API key */
export const GEMINI_API_KEY_ENV = 'GEMINI_API_KEY';

/** Environment variable name for Google API key (alternative) */
export const GOOGLE_API_KEY_ENV = 'GOOGLE_API_KEY';

/** Environment variable name for Gemini model selection */
export const GEMINI_MODEL_ENV = 'GEMINI_MODEL';

/** Default Gemini model */
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-pro';

/**
 * Instruction for changing chat title
 * Used in system prompts to instruct agents to call change_title function
 */
export const CHANGE_TITLE_INSTRUCTION = trimIdent(
  `Based on this message, call functions.happy__change_title to change chat session title that would represent the current task. If chat idea would change dramatically - call this function again to update the title.`
);

/**
 * Instruction for sending images to happy-app.
 * Teaches the agent to call the `send_image` MCP function whenever it
 * produces or saves an image locally, instead of merely mentioning the path
 * in its reply text (which the user would not see).
 */
export const SEND_IMAGE_INSTRUCTION = trimIdent(
  `Whenever you generate, save, or download an image (chart, screenshot, plot, rendered figure, generated PNG, etc.) to a local file path, ALWAYS call the function functions.happy__send_image with the absolute path so it appears as an image bubble in the user's happy app. Do not just mention the path in your reply — the user will not see it unless you call this function.`
);

