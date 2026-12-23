export type Pos = { lat: number; lng: number; acc: number };
/** مكان الموبايل بأعلى دقة متاحة. لو الموظف رفض أو الجهاز ماعرفش، بيرجع السبب بدل الموقع */
export function getPos(timeout = 15_000): Promise<Pos | { error: string }> {
  return new Promise((done) => {
    if (!('geolocation' in navigator)) return done({ error: 'الجهاز ده مش بيدعم تحديد الموقع' });
    if (!window.isSecureContext) return done({ error: 'الموقع بيشتغل بس على https، فاتسجل من غير موقع' });
    navigator.geolocation.getCurrentPosition(
      (p) => done({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy) }),
      (e) => done({ error: e.code === 1 ? 'إنت مسمحتش بالموقع، فاتسجل من غير موقع' : 'ماعرفناش نحدد موقعك، فاتسجل من غير موقع' }),
      { enableHighAccuracy: true, timeout, maximumAge: 0 },
    );
  });
}
export const mapUrl = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
