// Kelime verisine tek erişim noktası.
// Şu an js/data.js içindeki dummy listeyi döndürüyor. Veritabanına geçerken
// sadece bu fonksiyonu değiştirmek yeterli, örneğin:
//
//   async function getWords() {
//     const res = await fetch('/api/words');
//     return res.json(); // [{ id, en, tr, section, note }, ...]
//   }
//
// Beklenen alanlar: id, en (İngilizce), tr (Türkçe anlam), section (Bölüm), note (Not).
window.WordService = {
  async getWords() {
    return (window.YDS_DUMMY_WORDS || []).slice();
  },
};
