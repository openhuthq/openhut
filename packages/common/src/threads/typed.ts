const STOP = /^[\p{P}\p{S}\s]*stop[\p{P}\p{S}\s]*$/iu
const YES = /^\s*yes[\s.,!]*$/i

export const isStop = (text: string): boolean => STOP.test(text)
export const isYes = (text: string): boolean => YES.test(text)
