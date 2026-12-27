/**
 * Homepage copy written for kirana shop owners first.
 *
 * Rules for this file:
 * - Describe outcomes ("works without internet"), not technology ("SQLite", "Gemma", "ESC/POS").
 * - Keep technical detail in the Docs page, not here.
 * - Never present sample numbers as real traction — label them as sample data.
 * - Keep FAQ answers in sync with any FAQ structured data (JSON-LD) generated from them.
 */

export type HomeLang = 'english' | 'hindi' | 'hinglish';

export const HOME_LANG_OPTIONS: { value: HomeLang; label: string; htmlLang: string }[] = [
  { value: 'english', label: 'English', htmlLang: 'en' },
  { value: 'hindi', label: 'हिन्दी', htmlLang: 'hi' },
  { value: 'hinglish', label: 'Hinglish', htmlLang: 'en-IN' },
];

export type FeatureKey = 'billing' | 'udhaar' | 'gstUpi' | 'reminders' | 'accountant' | 'control';

export interface HomeCopy {
  skipToContent: string;
  tagline: string;
  nav: { features: string; pricing: string; faq: string; help: string; signIn: string; openMyShop: string };
  a11y: { language: string; largeText: string; highContrast: string };
  hero: {
    eyebrow: string;
    h1Lead: string;
    h1Accent: string;
    lead: string;
    primaryCta: string;
    secondaryCta: string;
    secondaryCtaSignedIn: string;
    secondaryCtaSignedInNoStore: string;
    helpLink: string;
    trust: string[];
    signedInAs: string;
    storesReady: (count: number, name: string) => string;
    noStoreYet: string;
  };
  preview: {
    sampleBadge: string;
    sampleNote: string;
    todaySales: string;
    todaySalesSub: string;
    udhaarDue: string;
    udhaarDueSub: string;
    billTitle: string;
    billBadge: string;
    lines: { name: string; amount: string }[];
    total: string;
    askTitle: string;
    askQuestion: string;
    askAnswer: string;
  };
  strip: string[];
  desktop: { badge: string; title: string; desc: string; platforms: string[]; note: string; cta: string };
  features: {
    badge: string;
    h2: string;
    sub: string;
    items: Record<FeatureKey, { title: string; desc: string }>;
  };
  how: {
    badge: string;
    h2: string;
    steps: { title: string; desc: string }[];
  };
  data: {
    badge: string;
    h2: string;
    sub: string;
    points: { title: string; desc: string }[];
  };
  pricing: {
    badge: string;
    h2: string;
    sub: string;
    plans: { name: string; price: string; who: string; points: string[]; cta: string }[];
    note: string;
  };
  compare: {
    badge: string;
    h2: string;
    note: string;
    headers: [string, string, string, string, string];
    rows: [string, string, string, string, string][];
  };
  faq: {
    badge: string;
    h2: string;
    items: { q: string; a: string }[];
  };
  finalCta: { h2: string; sub: string };
  footer: {
    about: string;
    product: string;
    help: string;
    trust: string;
    links: {
      demo: string;
      features: string;
      pricing: string;
      faq: string;
      guide: string;
      support: string;
      changelog: string;
      yourData: string;
      license: string;
      sourceCode: string;
    };
    madeFor: string;
  };
}

const english: HomeCopy = {
  skipToContent: 'Skip to main content',
  tagline: 'Billing & udhaar khata for kirana shops',
  nav: {
    features: 'Features',
    pricing: 'Pricing',
    faq: 'FAQ',
    help: 'Help guide',
    signIn: 'Sign in',
    openMyShop: 'Open my shop',
  },
  a11y: { language: 'Language', largeText: 'Bigger text', highContrast: 'High contrast' },
  hero: {
    eyebrow: 'Made for Indian kirana shops · Free during early access',
    h1Lead: 'Fast billing and a safe',
    h1Accent: 'udhaar khata',
    lead:
      'Make a bill in under 30 seconds, see who owes you money, print GST bills and take UPI payments. Install it on your shop computer and it keeps working even when the internet is down.',
    primaryCta: 'Try the live demo',
    secondaryCta: 'Create free store',
    secondaryCtaSignedIn: 'Open my shop',
    secondaryCtaSignedInNoStore: 'Create my store',
    helpLink: 'See how it works',
    trust: ['No sign-up needed for the demo', 'No credit card', 'English · हिन्दी · Hinglish'],
    signedInAs: 'Signed in as',
    storesReady: (count, name) => `${count} shop${count > 1 ? 's' : ''} ready (${name})`,
    noStoreYet: 'Create your first shop to start billing',
  },
  preview: {
    sampleBadge: 'Sample shop',
    sampleNote: 'Example numbers from our demo shop — not real customers.',
    todaySales: "Today's sales",
    todaySalesSub: '34 bills · cash + UPI',
    udhaarDue: 'Udhaar to collect',
    udhaarDueSub: 'from 23 customers',
    billTitle: 'Counter bill',
    billBadge: 'GST bill',
    lines: [
      { name: 'Aashirvaad Atta 10 kg × 1', amount: '₹435.00' },
      { name: 'Loose sugar — ₹50 worth (1.08 kg)', amount: '₹50.00' },
      { name: 'Fortune Mustard Oil 1 L × 2', amount: '₹304.00' },
    ],
    total: 'Total (GST included)',
    askTitle: 'Ask your Digital Accountant',
    askQuestion: '“Who owes me money for more than 30 days?”',
    askAnswer:
      'Sunita Agarwal — ₹1,150 for 34 days. Shall I send her a polite WhatsApp reminder with a UPI QR?',
  },
  strip: [
    'Take UPI on VoxPayment, GPay, Paytm & BHIM — no fee',
    'Print on small 2-inch / 3-inch bill printers or A4',
    'Works with barcode scanners & weighing scales',
    'Monthly GST reports ready for your CA',
  ],
  desktop: {
    badge: 'Coming soon',
    title: 'KiranaPulse app for Windows and Mac',
    desc:
      'Download it, double-click, and start billing — no technical setup, no internet needed. All your bills and udhaar stay on your shop computer. Until it is ready, use the free web portal today, or ask someone technical to install the free version from GitHub.',
    platforms: ['Windows 10 & 11', 'Mac (Apple & Intel)', 'Works without internet'],
    note: 'No launch date yet — we will announce it here and on GitHub first.',
    cta: 'Get notified on GitHub',
  },
  features: {
    badge: 'Everything your counter needs',
    h2: 'Less writing, faster billing, money comes back on time',
    sub: 'Simple enough for a helper on day one. Powerful enough for month-end GST.',
    items: {
      billing: {
        title: 'Bill a customer in under 30 seconds',
        desc:
          'Type “chini”, “चीनी” or “sugar” — all work. Sell loose items by weight or by amount (“₹50 ka sugar”). Keep one bill on hold while you serve the next customer.',
      },
      udhaar: {
        title: 'An udhaar khata you can trust',
        desc:
          'See who owes how much, and since when. Set a credit limit for each family. A customer can pay part cash, part UPI and keep the rest on udhaar — in one bill.',
      },
      gstUpi: {
        title: 'GST bills and UPI payments',
        desc:
          'Print a bill on a small printer or send it on WhatsApp. Show a UPI QR with the exact amount. Returns put items back into stock automatically.',
      },
      reminders: {
        title: 'Reminders that bring customers back',
        desc:
          'KiranaPulse notices when a regular family’s atta, rice or oil is about to run out and helps you send a friendly WhatsApp reminder — and shows how much extra it sold.',
      },
      accountant: {
        title: 'A Digital Accountant that talks your language',
        desc:
          'Ask “aaj ka hisaab?” or “who hasn’t paid in 30 days?” and get a straight answer. Works in your browser — nothing to download.',
      },
      control: {
        title: 'Your shop, your rules',
        desc:
          'Owner and helper get separate PINs, so a helper can’t give extra credit, take returns or see your reports. Customers who reply STOP are never messaged again. Take a locked backup anytime.',
      },
    },
  },
  how: {
    badge: 'Start in 3 steps',
    h2: 'How KiranaPulse works',
    steps: [
      {
        title: 'Try the demo shop',
        desc: 'Open our sample shop and make a bill yourself. No sign-up, no download.',
      },
      {
        title: 'Create your free store',
        desc:
          'Sign in with Email & Password or Google and fill in your shop name. Start with 53 common items already added — loose & packed atta, dal, oil, soap — or import your own Excel/CSV.',
      },
      {
        title: 'Bill, collect, relax',
        desc:
          'Make bills at the counter, collect udhaar with a UPI QR, and send your CA the GST report at month end.',
      },
    ],
  },
  data: {
    badge: 'Your data',
    h2: 'Where your shop data is kept',
    sub: 'Straight answers, no fine print.',
    points: [
      {
        title: 'On the free web portal',
        desc:
          'Your login (Email/Password or Google) and shop profile are saved in Google Cloud. During early access, bills and customer lists are kept on our server and can be reset when it restarts — so take a backup from Settings regularly.',
      },
      {
        title: 'On your own shop computer',
        desc:
          'Install KiranaPulse from GitHub and everything stays on your computer. Billing, udhaar and reports work without internet. Free forever.',
      },
      {
        title: 'Take it with you, or delete it',
        desc:
          'Download a locked backup from Settings anytime. To remove your shop from our server, open Store accounts and choose Delete.',
      },
      {
        title: 'Your customers are respected',
        desc:
          'Reminders go only to customers who agreed. Anyone who replies STOP is never messaged again. No ads, and your shop data is used only to run your shop.',
      },
    ],
  },
  pricing: {
    badge: 'Pricing',
    h2: 'Free today. Clear about tomorrow.',
    sub: 'No credit card. No hidden charges.',
    plans: [
      {
        name: 'Demo shop',
        price: '₹0',
        who: 'For anyone who wants to look around',
        points: ['Sample shop with real-looking items', 'No sign-up', 'Resets anytime'],
        cta: 'Try the live demo',
      },
      {
        name: 'Web portal',
        price: '₹0 during early access',
        who: 'For the first 100 kirana shops',
        points: ['Your own shop with Email or Google sign-in', 'Run more than one shop', 'Help over GitHub'],
        cta: 'Create free store',
      },
      {
        name: 'Your own computer',
        price: '₹0 forever',
        who: 'For shops that want to work fully offline',
        points: ['All data stays on your computer', 'Works without internet', 'Open source (MIT licence)', 'Windows & Mac app coming soon'],
        cta: 'Read the install guide',
      },
    ],
    note:
      'If the web portal ever becomes paid, we will tell you well in advance, and you can always download your data or move to the free self-installed version.',
  },
  compare: {
    badge: 'Compare',
    h2: 'How KiranaPulse is different',
    note:
      'Based on each app’s public website, checked December 2026. Apps change often — please check their websites for the latest features and prices.',
    headers: ['', 'KiranaPulse', 'Khatabook', 'myBillBook / Vyapar', 'VoxPayment / Soundbox apps'],
    rows: [
      ['Free and open source', 'Yes', 'No', 'No', 'No'],
      ['Install on your own computer, fully offline', 'Yes, free', 'No', 'Desktop app (paid plans)', 'No'],
      ['Udhaar khata', 'Yes', 'Yes', 'Yes', 'Not the main focus'],
      ['GST bills and reports', 'Yes', 'Basic', 'Yes', 'Not the main focus'],
      ['UPI QR payments', 'Yes', 'Yes', 'Yes', 'Yes'],
      ['Ask questions about your shop in Hinglish', 'Yes', 'No', 'No', 'No'],
    ],
  },
  faq: {
    badge: 'Questions',
    h2: 'Frequently asked questions',
    items: [
      {
        q: 'Does it work without internet?',
        a:
          'Yes, if you install KiranaPulse on your shop computer — billing, udhaar and reports all work without internet. The web portal at kiranapulse.cloud.run needs an internet connection.',
      },
      {
        q: 'Which printers work?',
        a:
          'Most 58 mm (2-inch) and 80 mm (3-inch) thermal bill printers that can print from your computer, and any normal A4 printer for full GST invoices. You can also send bills on WhatsApp instead of printing.',
      },
      {
        q: 'How is GST handled?',
        a:
          'All items are billed at MRP or a discount — GST is never added extra on top of the customer price. When you set up your shop you choose your GST type (not registered, composition, or regular), and for regular GST shops KiranaPulse calculates the GST already included inside MRP to prepare the monthly GSTR-1 / Tally reports your CA asks for.',
      },
      {
        q: 'Can I bring in my existing stock and udhaar?',
        a:
          'Yes. Upload an Excel (.xlsx) or CSV sheet of your items or existing customer udhaar right inside Inventory and Customers — with a sample sheet and full preview before saving. Free stores can also start with 53 common kirana items already added.',
      },
      {
        q: 'What will it cost later?',
        a:
          'Installing KiranaPulse on your own computer is free forever. The web portal is free during early access for the first 100 shops. If that changes we will announce it in advance, and you can always download your data.',
      },
      {
        q: 'Can my helper use it without seeing everything?',
        a:
          'Yes. The owner and the helper get separate PINs. Helpers can make bills; returns, credit above the limit, reports and settings need the owner PIN.',
      },
      {
        q: 'Is there an app for Windows or Mac?',
        a:
          'A one-click KiranaPulse app for Windows and Mac is coming soon, so you can install it like any other software and bill without internet. Until then, use the free web portal in any browser, or ask someone technical to install the free version from GitHub.',
      },
    ],
  },
  finalCta: {
    h2: 'See it working in 1 minute',
    sub: 'Open the demo shop, make a bill, and decide for yourself.',
  },
  footer: {
    about:
      'KiranaPulse is a free, open-source billing and udhaar app built for Indian kirana shops.',
    product: 'Product',
    help: 'Help',
    trust: 'Trust',
    links: {
      demo: 'Live demo',
      features: 'Features',
      pricing: 'Pricing',
      faq: 'FAQ',
      guide: 'Help guide',
      support: 'Report a problem',
      changelog: 'What’s new',
      yourData: 'Where your data is kept',
      license: 'Open-source licence (MIT)',
      sourceCode: 'Source code on GitHub',
    },
    madeFor: 'Made for Indian kirana shops',
  },
};

const hindi: HomeCopy = {
  skipToContent: 'मुख्य सामग्री पर जाएँ',
  tagline: 'किराना दुकान के लिए बिलिंग और उधार खाता',
  nav: {
    features: 'सुविधाएँ',
    pricing: 'कीमत',
    faq: 'सवाल-जवाब',
    help: 'मदद गाइड',
    signIn: 'साइन इन',
    openMyShop: 'मेरी दुकान खोलें',
  },
  a11y: { language: 'भाषा', largeText: 'बड़े अक्षर', highContrast: 'गहरा रंग' },
  hero: {
    eyebrow: 'भारतीय किराना दुकानों के लिए · शुरुआती दौर में मुफ़्त',
    h1Lead: 'तेज़ बिलिंग और भरोसेमंद',
    h1Accent: 'उधार खाता',
    lead:
      '30 सेकंड से कम में बिल बनाइए, देखिए किसका कितना उधार बाकी है, GST बिल छापिए और UPI से पैसे लीजिए। दुकान के कंप्यूटर पर इंस्टॉल करें तो इंटरनेट बंद होने पर भी चलता रहता है।',
    primaryCta: 'लाइव डेमो देखें',
    secondaryCta: 'मुफ़्त दुकान बनाएँ',
    secondaryCtaSignedIn: 'मेरी दुकान खोलें',
    secondaryCtaSignedInNoStore: 'मेरी दुकान बनाएँ',
    helpLink: 'यह कैसे काम करता है',
    trust: ['डेमो के लिए साइन-अप ज़रूरी नहीं', 'क्रेडिट कार्ड नहीं चाहिए', 'English · हिन्दी · Hinglish'],
    signedInAs: 'साइन इन:',
    storesReady: (count, name) => `${count} दुकान तैयार (${name})`,
    noStoreYet: 'बिलिंग शुरू करने के लिए अपनी पहली दुकान बनाएँ',
  },
  preview: {
    sampleBadge: 'नमूना दुकान',
    sampleNote: 'ये हमारी डेमो दुकान के उदाहरण आँकड़े हैं — असली ग्राहक नहीं।',
    todaySales: 'आज की बिक्री',
    todaySalesSub: '34 बिल · नकद + UPI',
    udhaarDue: 'वसूलना बाकी उधार',
    udhaarDueSub: '23 ग्राहकों से',
    billTitle: 'काउंटर बिल',
    billBadge: 'GST बिल',
    lines: [
      { name: 'आशीर्वाद आटा 10 किलो × 1', amount: '₹435.00' },
      { name: 'खुली चीनी — ₹50 की (1.08 किलो)', amount: '₹50.00' },
      { name: 'फॉर्च्यून सरसों तेल 1 लीटर × 2', amount: '₹304.00' },
    ],
    total: 'कुल (GST सहित)',
    askTitle: 'अपने डिजिटल अकाउंटेंट से पूछिए',
    askQuestion: '“30 दिन से ज़्यादा किसका उधार बाकी है?”',
    askAnswer: 'सुनीता अग्रवाल — ₹1,150, 34 दिन से। क्या UPI QR के साथ विनम्र WhatsApp याद दिलाऊँ?',
  },
  strip: [
    'VoxPayment, GPay, Paytm और BHIM से UPI — कोई शुल्क नहीं',
    'छोटे 2-इंच / 3-इंच बिल प्रिंटर या A4 पर छापें',
    'बारकोड स्कैनर और तराज़ू के साथ काम करता है',
    'CA के लिए महीने की GST रिपोर्ट तैयार',
  ],
  desktop: {
    badge: 'जल्द आ रहा है',
    title: 'Windows और Mac के लिए KiranaPulse ऐप',
    desc:
      'डाउनलोड कीजिए, डबल-क्लिक कीजिए और बिल बनाना शुरू — कोई तकनीकी झंझट नहीं, इंटरनेट की ज़रूरत नहीं। सारे बिल और उधार आपकी दुकान के कंप्यूटर पर ही रहेंगे। तब तक आज ही मुफ़्त वेब पोर्टल इस्तेमाल कीजिए, या किसी तकनीकी जानकार से GitHub वाला मुफ़्त वर्ज़न इंस्टॉल करवाइए।',
    platforms: ['Windows 10 और 11', 'Mac (Apple और Intel)', 'बिना इंटरनेट चलेगा'],
    note: 'अभी लॉन्च की तारीख तय नहीं — हम सबसे पहले यहाँ और GitHub पर बताएँगे।',
    cta: 'GitHub पर अपडेट पाएँ',
  },
  features: {
    badge: 'काउंटर की हर ज़रूरत',
    h2: 'कम लिखना, तेज़ बिलिंग, पैसा समय पर वापस',
    sub: 'हेल्पर पहले दिन से चला ले। महीने के आख़िर की GST के लिए भी पूरा।',
    items: {
      billing: {
        title: '30 सेकंड से कम में बिल',
        desc:
          '“चीनी”, “chini” या “sugar” — कुछ भी लिखिए। खुला सामान वज़न से या रुपये से बेचिए (“₹50 की चीनी”)। अगले ग्राहक को संभालते समय एक बिल रोक कर रखिए।',
      },
      udhaar: {
        title: 'भरोसेमंद उधार खाता',
        desc:
          'किसका कितना उधार है और कब से — सब दिखता है। हर परिवार की उधार सीमा तय करें। ग्राहक कुछ नकद, कुछ UPI और बाकी उधार — एक ही बिल में।',
      },
      gstUpi: {
        title: 'GST बिल और UPI भुगतान',
        desc:
          'छोटे प्रिंटर पर बिल छापें या WhatsApp पर भेजें। सही रकम वाला UPI QR दिखाएँ। वापसी होने पर सामान अपने-आप स्टॉक में जुड़ जाता है।',
      },
      reminders: {
        title: 'याद दिलाइए, ग्राहक वापस आएँ',
        desc:
          'जब किसी नियमित परिवार का आटा, चावल या तेल ख़त्म होने वाला हो, KiranaPulse बताता है और WhatsApp पर प्यार से याद दिलाने में मदद करता है — और दिखाता है कि इससे कितनी ज़्यादा बिक्री हुई।',
      },
      accountant: {
        title: 'आपकी भाषा में डिजिटल अकाउंटेंट',
        desc:
          '“आज का हिसाब?” या “30 दिन से किसने पैसे नहीं दिए?” पूछिए और सीधा जवाब पाइए। ब्राउज़र में चलता है — कुछ डाउनलोड नहीं करना।',
      },
      control: {
        title: 'आपकी दुकान, आपके नियम',
        desc:
          'मालिक और हेल्पर के अलग PIN — हेल्पर सीमा से ज़्यादा उधार नहीं दे सकता, वापसी नहीं ले सकता और रिपोर्ट नहीं देख सकता। जो ग्राहक STOP लिखे, उसे फिर कभी संदेश नहीं जाता। कभी भी लॉक बैकअप लें।',
      },
    },
  },
  how: {
    badge: '3 कदम में शुरू',
    h2: 'KiranaPulse कैसे काम करता है',
    steps: [
      {
        title: 'डेमो दुकान आज़माइए',
        desc: 'हमारी नमूना दुकान खोलिए और खुद एक बिल बनाइए। न साइन-अप, न डाउनलोड।',
      },
      {
        title: 'अपनी मुफ़्त दुकान बनाइए',
        desc:
          'Email व पासवर्ड या Google से साइन इन करें और दुकान का नाम भरें। 53 आम सामान (खुला और पैक्ड आटा, दाल, तेल, साबुन) पहले से जुड़े मिलेंगे — या अपनी Excel/CSV शीट अपलोड करें।',
      },
      {
        title: 'बिल बनाइए, उधार वसूलिए, आराम कीजिए',
        desc: 'काउंटर पर बिल बनाइए, UPI QR से उधार वसूलिए और महीने के आख़िर में CA को GST रिपोर्ट भेजिए।',
      },
    ],
  },
  data: {
    badge: 'आपका डेटा',
    h2: 'आपकी दुकान का डेटा कहाँ रहता है',
    sub: 'सीधे जवाब, कोई छोटे अक्षर नहीं।',
    points: [
      {
        title: 'मुफ़्त वेब पोर्टल पर',
        desc:
          'आपका Email/Google लॉगिन और दुकान की प्रोफ़ाइल Google Cloud में सुरक्षित रहती है। शुरुआती दौर में बिल और ग्राहक सूची हमारे सर्वर पर रहती है और सर्वर रीस्टार्ट होने पर मिट सकती है — इसलिए Settings से नियमित बैकअप लें।',
      },
      {
        title: 'अपनी दुकान के कंप्यूटर पर',
        desc:
          'GitHub से KiranaPulse इंस्टॉल करें, सब कुछ आपके कंप्यूटर पर ही रहेगा। बिलिंग, उधार और रिपोर्ट बिना इंटरनेट के चलते हैं। हमेशा मुफ़्त।',
      },
      {
        title: 'साथ ले जाइए या मिटा दीजिए',
        desc:
          'Settings से कभी भी लॉक बैकअप डाउनलोड करें। हमारे सर्वर से दुकान हटाने के लिए Store accounts में जाकर Delete चुनें।',
      },
      {
        title: 'ग्राहकों का सम्मान',
        desc:
          'याद-दिहानी सिर्फ़ उन्हीं ग्राहकों को जाती है जिन्होंने हाँ कहा। STOP लिखने वाले को फिर कभी संदेश नहीं। कोई विज्ञापन नहीं, और आपका डेटा सिर्फ़ आपकी दुकान चलाने के लिए।',
      },
    ],
  },
  pricing: {
    badge: 'कीमत',
    h2: 'आज मुफ़्त। कल के बारे में साफ़ बात।',
    sub: 'क्रेडिट कार्ड नहीं। कोई छुपा शुल्क नहीं।',
    plans: [
      {
        name: 'डेमो दुकान',
        price: '₹0',
        who: 'जो बस देखना चाहते हैं',
        points: ['असली जैसे सामान वाली नमूना दुकान', 'साइन-अप नहीं', 'कभी भी रीसेट'],
        cta: 'लाइव डेमो देखें',
      },
      {
        name: 'वेब पोर्टल',
        price: 'शुरुआती दौर में ₹0',
        who: 'पहली 100 किराना दुकानों के लिए',
        points: ['Email या Google साइन-इन के साथ अपनी दुकान', 'एक से ज़्यादा दुकान चलाएँ', 'GitHub पर मदद'],
        cta: 'मुफ़्त दुकान बनाएँ',
      },
      {
        name: 'अपना कंप्यूटर',
        price: 'हमेशा ₹0',
        who: 'जो पूरी तरह बिना इंटरनेट चलाना चाहते हैं',
        points: ['सारा डेटा आपके कंप्यूटर पर', 'बिना इंटरनेट चलता है', 'ओपन सोर्स (MIT लाइसेंस)', 'Windows और Mac ऐप जल्द आ रहा है'],
        cta: 'इंस्टॉल गाइड पढ़ें',
      },
    ],
    note:
      'अगर कभी वेब पोर्टल पैसे वाला हुआ, तो हम काफ़ी पहले बताएँगे, और आप हमेशा अपना डेटा डाउनलोड कर सकते हैं या मुफ़्त इंस्टॉल वाले वर्ज़न पर जा सकते हैं।',
  },
  compare: {
    badge: 'तुलना',
    h2: 'KiranaPulse कैसे अलग है',
    note:
      'हर ऐप की सार्वजनिक वेबसाइट के आधार पर, दिसंबर 2026 में जाँचा गया। ऐप बदलते रहते हैं — ताज़ा जानकारी के लिए उनकी वेबसाइट देखें।',
    headers: ['', 'KiranaPulse', 'Khatabook', 'myBillBook / Vyapar', 'VoxPayment / Soundbox apps'],
    rows: [
      ['मुफ़्त और ओपन सोर्स', 'हाँ', 'नहीं', 'नहीं', 'नहीं'],
      ['अपने कंप्यूटर पर, पूरी तरह ऑफ़लाइन', 'हाँ, मुफ़्त', 'नहीं', 'डेस्कटॉप ऐप (पेड प्लान)', 'नहीं'],
      ['उधार खाता', 'हाँ', 'हाँ', 'हाँ', 'मुख्य काम नहीं'],
      ['GST बिल और रिपोर्ट', 'हाँ', 'बेसिक', 'हाँ', 'मुख्य काम नहीं'],
      ['UPI QR भुगतान', 'हाँ', 'हाँ', 'हाँ', 'हाँ'],
      ['दुकान के बारे में हिंदी/Hinglish में सवाल पूछें', 'हाँ', 'नहीं', 'नहीं', 'नहीं'],
    ],
  },
  faq: {
    badge: 'सवाल',
    h2: 'अक्सर पूछे जाने वाले सवाल',
    items: [
      {
        q: 'क्या यह बिना इंटरनेट के चलता है?',
        a:
          'हाँ, अगर आप KiranaPulse को दुकान के कंप्यूटर पर इंस्टॉल करें — बिलिंग, उधार और रिपोर्ट सब बिना इंटरनेट के चलते हैं। kiranapulse.cloud.run वाले वेब पोर्टल के लिए इंटरनेट चाहिए।',
      },
      {
        q: 'कौन-से प्रिंटर चलते हैं?',
        a:
          'ज़्यादातर 58 mm (2-इंच) और 80 mm (3-इंच) थर्मल बिल प्रिंटर जो आपके कंप्यूटर से छाप सकें, और पूरे GST बिल के लिए कोई भी A4 प्रिंटर। चाहें तो छापने की जगह WhatsApp पर बिल भेजें।',
      },
      {
        q: 'GST कैसे संभाला जाता है?',
        a:
          'सभी सामान हमेशा MRP या छूट पर ही बिल होते हैं — ग्राहक से GST अलग से कभी नहीं जोड़ा जाता। दुकान बनाते समय आप अपना GST प्रकार चुनते हैं (पंजीकृत नहीं, कंपोज़िशन, या रेगुलर), और रेगुलर दुकानों के लिए KiranaPulse MRP में पहले से शामिल GST निकालकर CA के लिए मासिक GSTR-1 / Tally रिपोर्ट तैयार कर देता है।',
      },
      {
        q: 'क्या मैं अपना पुराना स्टॉक और उधार ला सकता हूँ?',
        a:
          'हाँ। इन्वेंटरी और ग्राहक पेज से सीधे अपने सामान और पुराने उधार की Excel (.xlsx) या CSV फ़ाइल अपलोड करें — सेव करने से पहले हर लाइन की जाँच दिखेगी। मुफ़्त दुकान 53 आम किराना सामान के साथ भी शुरू हो सकती है।',
      },
      {
        q: 'आगे चलकर कितना पैसा लगेगा?',
        a:
          'अपने कंप्यूटर पर KiranaPulse हमेशा मुफ़्त है। वेब पोर्टल शुरुआती दौर में पहली 100 दुकानों के लिए मुफ़्त है। बदलाव होने पर हम पहले से बताएँगे, और आप हमेशा अपना डेटा डाउनलोड कर सकते हैं।',
      },
      {
        q: 'क्या हेल्पर सब कुछ देखे बिना इस्तेमाल कर सकता है?',
        a:
          'हाँ। मालिक और हेल्पर के अलग PIN होते हैं। हेल्पर बिल बना सकता है; वापसी, सीमा से ज़्यादा उधार, रिपोर्ट और सेटिंग मालिक के PIN से ही होते हैं।',
      },
      {
        q: 'क्या Windows या Mac के लिए ऐप है?',
        a:
          'Windows और Mac के लिए एक-क्लिक KiranaPulse ऐप जल्द आ रहा है, ताकि आप इसे किसी भी दूसरे सॉफ़्टवेयर की तरह इंस्टॉल करके बिना इंटरनेट बिल बना सकें। तब तक किसी भी ब्राउज़र में मुफ़्त वेब पोर्टल इस्तेमाल कीजिए, या किसी तकनीकी जानकार से GitHub वाला मुफ़्त वर्ज़न इंस्टॉल करवाइए।',
      },
    ],
  },
  finalCta: {
    h2: '1 मिनट में चलता हुआ देखिए',
    sub: 'डेमो दुकान खोलिए, एक बिल बनाइए, और खुद तय कीजिए।',
  },
  footer: {
    about: 'KiranaPulse भारतीय किराना दुकानों के लिए बना मुफ़्त, ओपन-सोर्स बिलिंग और उधार ऐप है।',
    product: 'प्रोडक्ट',
    help: 'मदद',
    trust: 'भरोसा',
    links: {
      demo: 'लाइव डेमो',
      features: 'सुविधाएँ',
      pricing: 'कीमत',
      faq: 'सवाल-जवाब',
      guide: 'मदद गाइड',
      support: 'समस्या बताएँ',
      changelog: 'नया क्या है',
      yourData: 'आपका डेटा कहाँ रहता है',
      license: 'ओपन-सोर्स लाइसेंस (MIT)',
      sourceCode: 'GitHub पर सोर्स कोड',
    },
    madeFor: 'भारतीय किराना दुकानों के लिए बना',
  },
};

const hinglish: HomeCopy = {
  skipToContent: 'Main content par jaayein',
  tagline: 'Kirana dukaan ke liye billing aur udhaar khata',
  nav: {
    features: 'Features',
    pricing: 'Keemat',
    faq: 'Sawaal-Jawaab',
    help: 'Help guide',
    signIn: 'Sign in',
    openMyShop: 'Meri dukaan kholein',
  },
  a11y: { language: 'Bhasha', largeText: 'Bade akshar', highContrast: 'Gehra rang' },
  hero: {
    eyebrow: 'Indian kirana dukaanon ke liye · Early access mein free',
    h1Lead: 'Tez billing aur bharosemand',
    h1Accent: 'udhaar khata',
    lead:
      '30 second se kam mein bill banaiye, dekhiye kiska kitna udhaar baaki hai, GST bill print kijiye aur UPI se paise lijiye. Dukaan ke computer par install karein toh internet band hone par bhi chalta rehta hai.',
    primaryCta: 'Live demo dekhein',
    secondaryCta: 'Free dukaan banayein',
    secondaryCtaSignedIn: 'Meri dukaan kholein',
    secondaryCtaSignedInNoStore: 'Meri dukaan banayein',
    helpLink: 'Yeh kaise kaam karta hai',
    trust: ['Demo ke liye sign-up zaroori nahi', 'Credit card nahi chahiye', 'English · हिन्दी · Hinglish'],
    signedInAs: 'Signed in:',
    storesReady: (count, name) => `${count} dukaan ready (${name})`,
    noStoreYet: 'Billing shuru karne ke liye apni pehli dukaan banayein',
  },
  preview: {
    sampleBadge: 'Sample dukaan',
    sampleNote: 'Yeh hamari demo dukaan ke example numbers hain — asli customers nahi.',
    todaySales: 'Aaj ki bikri',
    todaySalesSub: '34 bill · cash + UPI',
    udhaarDue: 'Vasoolna baaki udhaar',
    udhaarDueSub: '23 customers se',
    billTitle: 'Counter bill',
    billBadge: 'GST bill',
    lines: [
      { name: 'Aashirvaad Atta 10 kg × 1', amount: '₹435.00' },
      { name: 'Khuli chini — ₹50 ki (1.08 kg)', amount: '₹50.00' },
      { name: 'Fortune Sarson Tel 1 L × 2', amount: '₹304.00' },
    ],
    total: 'Total (GST shaamil)',
    askTitle: 'Apne Digital Accountant se poochiye',
    askQuestion: '“30 din se zyada kiska udhaar baaki hai?”',
    askAnswer: 'Sunita Agarwal — ₹1,150, 34 din se. Kya UPI QR ke saath polite WhatsApp reminder bhejoon?',
  },
  strip: [
    'VoxPayment, GPay, Paytm aur BHIM se UPI — koi fee nahi',
    'Chhote 2-inch / 3-inch bill printer ya A4 par print',
    'Barcode scanner aur taraazu ke saath chalta hai',
    'CA ke liye mahine ki GST report ready',
  ],
  desktop: {
    badge: 'Jald aa raha hai',
    title: 'Windows aur Mac ke liye KiranaPulse app',
    desc:
      'Download kijiye, double-click kijiye aur billing shuru — koi technical jhanjhat nahi, internet ki zaroorat nahi. Saare bill aur udhaar aapki dukaan ke computer par hi rahenge. Tab tak aaj hi free web portal use kijiye, ya kisi technical jaankar se GitHub wala free version install karwaiye.',
    platforms: ['Windows 10 aur 11', 'Mac (Apple aur Intel)', 'Bina internet chalega'],
    note: 'Abhi launch date tay nahi — hum sabse pehle yahan aur GitHub par batayenge.',
    cta: 'GitHub par update paayein',
  },
  features: {
    badge: 'Counter ki har zaroorat',
    h2: 'Kam likhna, tez billing, paisa time par wapas',
    sub: 'Helper pehle din se chala le. Mahine ke end ki GST ke liye bhi poora.',
    items: {
      billing: {
        title: '30 second se kam mein bill',
        desc:
          '“chini”, “चीनी” ya “sugar” — kuch bhi likhiye. Khula samaan wazan se ya rupaye se bechiye (“₹50 ki chini”). Agle customer ko sambhalte waqt ek bill hold par rakhiye.',
      },
      udhaar: {
        title: 'Bharosemand udhaar khata',
        desc:
          'Kiska kitna udhaar hai aur kab se — sab dikhta hai. Har parivaar ki udhaar limit set karein. Customer thoda cash, thoda UPI aur baaki udhaar — ek hi bill mein.',
      },
      gstUpi: {
        title: 'GST bill aur UPI payment',
        desc:
          'Chhote printer par bill print karein ya WhatsApp par bhejein. Sahi amount wala UPI QR dikhayein. Return hone par samaan apne-aap stock mein jud jaata hai.',
      },
      reminders: {
        title: 'Yaad dilaiye, customer wapas aayein',
        desc:
          'Jab kisi regular parivaar ka atta, chawal ya tel khatam hone wala ho, KiranaPulse batata hai aur WhatsApp par pyaar se yaad dilane mein madad karta hai — aur dikhata hai ki isse kitni extra bikri hui.',
      },
      accountant: {
        title: 'Aapki bhasha mein Digital Accountant',
        desc:
          '“Aaj ka hisaab?” ya “30 din se kisne paise nahi diye?” poochiye aur seedha jawaab paiye. Browser mein chalta hai — kuch download nahi karna.',
      },
      control: {
        title: 'Aapki dukaan, aapke niyam',
        desc:
          'Owner aur helper ke alag PIN — helper limit se zyada udhaar nahi de sakta, return nahi le sakta aur report nahi dekh sakta. Jo customer STOP likhe, use phir kabhi message nahi jaata. Kabhi bhi locked backup lein.',
      },
    },
  },
  how: {
    badge: '3 step mein shuru',
    h2: 'KiranaPulse kaise kaam karta hai',
    steps: [
      {
        title: 'Demo dukaan try kijiye',
        desc: 'Hamari sample dukaan kholiye aur khud ek bill banaiye. Na sign-up, na download.',
      },
      {
        title: 'Apni free dukaan banaiye',
        desc:
          'Email aur password ya Google se sign in karein aur dukaan ka naam bharein. 53 common items (khula aur packed atta, dal, tel, sabun) pehle se jude milenge — ya apni Excel/CSV sheet upload karein.',
      },
      {
        title: 'Bill banaiye, udhaar vasooliye, aaram kijiye',
        desc: 'Counter par bill banaiye, UPI QR se udhaar vasooliye aur mahine ke end mein CA ko GST report bhejiye.',
      },
    ],
  },
  data: {
    badge: 'Aapka data',
    h2: 'Aapki dukaan ka data kahaan rehta hai',
    sub: 'Seedhe jawaab, koi chhote akshar nahi.',
    points: [
      {
        title: 'Free web portal par',
        desc:
          'Aapka Email/Google login aur dukaan ki profile Google Cloud mein safe rehti hai. Early access mein bill aur customer list hamare server par rehti hai aur server restart hone par mit sakti hai — isliye Settings se regular backup lein.',
      },
      {
        title: 'Apni dukaan ke computer par',
        desc:
          'GitHub se KiranaPulse install karein, sab kuch aapke computer par hi rahega. Billing, udhaar aur report bina internet ke chalte hain. Hamesha free.',
      },
      {
        title: 'Saath le jaaiye ya delete kijiye',
        desc:
          'Settings se kabhi bhi locked backup download karein. Hamare server se dukaan hatane ke liye Store accounts mein jaakar Delete chunein.',
      },
      {
        title: 'Customers ki izzat',
        desc:
          'Reminder sirf unhi customers ko jaata hai jinhone haan kaha. STOP likhne wale ko phir kabhi message nahi. Koi ads nahi, aur aapka data sirf aapki dukaan chalane ke liye.',
      },
    ],
  },
  pricing: {
    badge: 'Keemat',
    h2: 'Aaj free. Kal ke baare mein saaf baat.',
    sub: 'Credit card nahi. Koi chhupa charge nahi.',
    plans: [
      {
        name: 'Demo dukaan',
        price: '₹0',
        who: 'Jo bas dekhna chahte hain',
        points: ['Asli jaise samaan wali sample dukaan', 'Sign-up nahi', 'Kabhi bhi reset'],
        cta: 'Live demo dekhein',
      },
      {
        name: 'Web portal',
        price: 'Early access mein ₹0',
        who: 'Pehli 100 kirana dukaanon ke liye',
        points: ['Email ya Google sign-in ke saath apni dukaan', 'Ek se zyada dukaan chalayein', 'GitHub par madad'],
        cta: 'Free dukaan banayein',
      },
      {
        name: 'Apna computer',
        price: 'Hamesha ₹0',
        who: 'Jo poori tarah bina internet chalana chahte hain',
        points: ['Saara data aapke computer par', 'Bina internet chalta hai', 'Open source (MIT licence)', 'Windows aur Mac app jald aa raha hai'],
        cta: 'Install guide padhein',
      },
    ],
    note:
      'Agar kabhi web portal paid hua, toh hum kaafi pehle batayenge, aur aap hamesha apna data download kar sakte hain ya free install wale version par ja sakte hain.',
  },
  compare: {
    badge: 'Tulna',
    h2: 'KiranaPulse kaise alag hai',
    note:
      'Har app ki public website ke aadhaar par, December 2026 mein check kiya gaya. Apps badalte rehte hain — latest jaankari ke liye unki website dekhein.',
    headers: ['', 'KiranaPulse', 'Khatabook', 'myBillBook / Vyapar', 'VoxPayment / Soundbox apps'],
    rows: [
      ['Free aur open source', 'Haan', 'Nahi', 'Nahi', 'Nahi'],
      ['Apne computer par, poori tarah offline', 'Haan, free', 'Nahi', 'Desktop app (paid plan)', 'Nahi'],
      ['Udhaar khata', 'Haan', 'Haan', 'Haan', 'Main kaam nahi'],
      ['GST bill aur report', 'Haan', 'Basic', 'Haan', 'Main kaam nahi'],
      ['UPI QR payment', 'Haan', 'Haan', 'Haan', 'Haan'],
      ['Dukaan ke baare mein Hinglish mein sawaal poochein', 'Haan', 'Nahi', 'Nahi', 'Nahi'],
    ],
  },
  faq: {
    badge: 'Sawaal',
    h2: 'Aksar pooche jaane wale sawaal',
    items: [
      {
        q: 'Kya yeh bina internet ke chalta hai?',
        a:
          'Haan, agar aap KiranaPulse ko dukaan ke computer par install karein — billing, udhaar aur report sab bina internet ke chalte hain. kiranapulse.cloud.run wale web portal ke liye internet chahiye.',
      },
      {
        q: 'Kaun-se printer chalte hain?',
        a:
          'Zyaadatar 58 mm (2-inch) aur 80 mm (3-inch) thermal bill printer jo aapke computer se print kar sakein, aur poore GST bill ke liye koi bhi A4 printer. Chahein toh print ki jagah WhatsApp par bill bhejein.',
      },
      {
        q: 'GST kaise handle hota hai?',
        a:
          'Sabhi samaan hamesha MRP ya discount par hi bill hote hain — grahak par GST alag se kabhi nahi lagta. Dukaan banate waqt aap apna GST type chunte hain (registered nahi, composition, ya regular), aur regular dukaanon ke liye KiranaPulse MRP ke andar shaamil GST nikaal kar CA ke liye mahine ki GSTR-1 / Tally report taiyaar karta hai.',
      },
      {
        q: 'Kya main apna purana stock aur udhaar la sakta hoon?',
        a:
          'Haan. Inventory aur Customers page se seedhe apne samaan aur purane udhaar ki Excel (.xlsx) ya CSV file upload karein — save karne se pehle har row ka preview dikhega. Free dukaan 53 common kirana items ke saath bhi shuru ho sakti hai.',
      },
      {
        q: 'Aage chalkar kitna paisa lagega?',
        a:
          'Apne computer par KiranaPulse hamesha free hai. Web portal early access mein pehli 100 dukaanon ke liye free hai. Badlaav hone par hum pehle se batayenge, aur aap hamesha apna data download kar sakte hain.',
      },
      {
        q: 'Kya helper sab kuch dekhe bina use kar sakta hai?',
        a:
          'Haan. Owner aur helper ke alag PIN hote hain. Helper bill bana sakta hai; return, limit se zyada udhaar, report aur settings owner PIN se hi hote hain.',
      },
      {
        q: 'Kya Windows ya Mac ke liye app hai?',
        a:
          'Windows aur Mac ke liye one-click KiranaPulse app jald aa raha hai, taaki aap ise kisi bhi doosre software ki tarah install karke bina internet bill bana sakein. Tab tak kisi bhi browser mein free web portal use kijiye, ya kisi technical jaankar se GitHub wala free version install karwaiye.',
      },
    ],
  },
  finalCta: {
    h2: '1 minute mein chalta hua dekhiye',
    sub: 'Demo dukaan kholiye, ek bill banaiye, aur khud decide kijiye.',
  },
  footer: {
    about: 'KiranaPulse Indian kirana dukaanon ke liye bana free, open-source billing aur udhaar app hai.',
    product: 'Product',
    help: 'Madad',
    trust: 'Bharosa',
    links: {
      demo: 'Live demo',
      features: 'Features',
      pricing: 'Keemat',
      faq: 'Sawaal-Jawaab',
      guide: 'Help guide',
      support: 'Problem batayein',
      changelog: 'Naya kya hai',
      yourData: 'Aapka data kahaan rehta hai',
      license: 'Open-source licence (MIT)',
      sourceCode: 'GitHub par source code',
    },
    madeFor: 'Indian kirana dukaanon ke liye bana',
  },
};

export const HOME_COPY: Record<HomeLang, HomeCopy> = { english, hindi, hinglish };

const HOME_LANG_STORAGE_KEY = 'kp-home-lang';

export function readStoredHomeLang(): HomeLang {
  if (typeof window === 'undefined') return 'english';
  try {
    const stored = window.localStorage.getItem(HOME_LANG_STORAGE_KEY);
    if (stored === 'english' || stored === 'hindi' || stored === 'hinglish') return stored;
  } catch {
    /* storage unavailable (private mode / sandboxed iframe) */
  }
  return 'english';
}

export function storeHomeLang(lang: HomeLang): void {
  try {
    window.localStorage.setItem(HOME_LANG_STORAGE_KEY, lang);
  } catch {
    /* ignore */
  }
}
