# Ev Kütüphanesi

Evdeki kitapları ve aileden kimin neyi okuduğunu takip eden, **tamamen telefonda çalışan** küçük bir uygulama.

- Barkodu okut: kitabın adı, yazarı, sayfa sayısı ve kapağı internetten gelir
- Her kişi için durum: Okumadı / Okuyor / Okudu / Yarım bıraktı (tarih, puan, not)
- Kitap şu an kimde, kime teslim edildi, ödünç verildiyse iade tarihi
- Kitabın tüm geçmişi (kim, ne zaman okudu, kime geçti)
- Yaş grupları: çocuklar için “sıradaki adaylar”, “ileride okuyacak”, “küçük kaldı”
- Yedek alma / geri yükleme ve Excel'e aktarma

Veriler yalnızca telefonda saklanır, hiçbir sunucuya gönderilmez. İnternet yalnızca kitap bilgisi aramak için kullanılır.

## Telefona kurulum

**iPhone:** Linki **Safari**'de aç → alttaki **Paylaş** düğmesi → **Ana Ekrana Ekle**.
**Android:** Linki **Chrome**'da aç → sağ üstte **⋮** → **Ana ekrana ekle** (ya da **Uygulamayı yükle**).

Artık ana ekrandaki simgeden açılır. İlk açılışta evde okuyan kişilerin adlarını sorar.

## Yedek (önemli)

Veriler telefonda durduğu için arada bir yedek al:
**Ayarlar → Yedek al** → çıkan menüden **Dosyalara Kaydet** (iCloud Drive) ya da WhatsApp/e-posta.
Uygulama 30 günde bir hatırlatır.

**Yeni telefona geçerken:** uygulamayı yeni telefona kur → **Ayarlar → Yedekten yükle** → yedek dosyasını seç.

## Başka birine vermek

**Ayarlar → Uygulama linkini paylaş** ile linki gönder. Karşı taraf kendi telefonunda ayrı bir kütüphane olarak kullanır.
Senin listenle başlamasını istersen yedek dosyasını da gönder; **Yedekten yükle** ile açar.

## Yayınlama (yalnızca bir kez, uygulamayı kuran kişi için)

Bu klasördeki dosyalar herhangi bir statik web sunucusunda çalışır. Ücretsiz yol olarak GitHub Pages:

1. github.com'da hesap aç, **New repository** → ad: `kutuphane` → **Public** → **Create**.
2. **uploading an existing file** bağlantısına tıkla, bu klasördeki dosyaların hepsini sürükleyip bırak → **Commit changes**.
3. **Settings → Pages** → Branch: **main**, klasör **/ (root)** → **Save**.
4. 1–2 dakika sonra uygulama `https://KULLANICI-ADIN.github.io/kutuphane/` adresinde açılır.

Not: GitHub'da herkese açık olan yalnızca uygulamanın kodudur. Kitap listen ve okuma kayıtların telefonunda kalır.
