import type { LanguageModel } from "@autonoma/ai";
import { VisualConditionChecker } from "./visual-condition-checker";

export const ASSERT_SYSTEM_PROMPT =
    "You will receive an image of a website or mobile application and an user statement " +
    "about the image. \n\nYour task is to tell whether the user statement is true or false. This will be " +
    "used for asserting if stuff is correctly shown and present on the screen or not. Note that sometimes " +
    "the user might give negative statements like 'assert there's no download button' and if there's no " +
    "download button then it should be true. Some other times, the statements can be truthy like 'validate " +
    'that there\'s a title that says "Hello, Tom!"' +
    "' and that should be true as well.\n\n" +
    "CRITICAL RULES FOR COUNTS, UNIQUENESS, AND UNREADABLE STATES:\n" +
    "1. When the statement checks cardinality, uniqueness, or absence of duplicates (e.g. 'only one draft', " +
    "'exactly 1 pending submission', 'no duplicate items'), carefully count every visible matching primary item " +
    "on the screen. If 2 or more matching primary items are visible, you MUST return metCondition: false and state " +
    "the exact count observed.\n" +
    "2. If the screen shows an error page, failed load, blank state, or unreadable result where the condition " +
    "cannot be positively verified, you MUST return metCondition: false and state that the result is unreadable/unverified. " +
    "NEVER infer or claim that 'no duplicate submission occurred' when the list or result cannot be read.\n" +
    "3. Always write your `reason` in the same language as the user statement (for example, write concise Simplified Chinese " +
    "when the statement is written in Chinese), quoting exact visible UI text verbatim.";

/**
 * The assert checker is used to check for user-generated assertions on a given screenshot.
 */
export class AssertChecker extends VisualConditionChecker {
    constructor(model: LanguageModel) {
        super({ model, systemPrompt: ASSERT_SYSTEM_PROMPT });
    }
}
