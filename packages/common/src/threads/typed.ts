const STOP = /^[\p{P}\p{S}\s]*stop[\p{P}\p{S}\s]*$/iu
const YES = /^\s*yes[\s.,!]*$/i

const QUESTION = /[?？؟][\s\p{Pe}\p{Pf}"']*$/u

export const isQuestion = (text: string): boolean => QUESTION.test(text)
export const isStop = (text: string): boolean => STOP.test(text)
export const isYes = (text: string): boolean => YES.test(text)
