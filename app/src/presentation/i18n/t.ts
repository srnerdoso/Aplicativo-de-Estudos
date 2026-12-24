import { TranslationKey, ptBr } from "./pt-br";

export type TranslationParams = Readonly<Record<string, string | number>>;

export function t(key: TranslationKey, params?: TranslationParams): string {
  const template: string = ptBr[key];
  if (!params) {
    return template;
  }

  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const value = params[token];
    return value === undefined ? match : String(value);
  });
}
