export const parseList = (text) => text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
export const wispList = (text) => parseList(text).filter((l) => /^(wss?|https?):\/\//.test(l));
