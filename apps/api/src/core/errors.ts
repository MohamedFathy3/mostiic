export class AppError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const notFound = (what = 'الحاجة دي') => new AppError(404, `${what} مش موجودة`);
export const forbidden = () => new AppError(403, 'مالكش صلاحية تعمل ده');
export const rule = (message: string) => new AppError(409, message);
