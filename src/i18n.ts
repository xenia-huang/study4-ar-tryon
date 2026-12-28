/**
 * Bilingual display (English first, Traditional Chinese underneath).
 * Config files and logs keep the English text; translation happens only for display.
 * `bi(en)` returns "English\n中文"; esc() in the session turns the newline into a Chinese line.
 */
export const ZH: Record<string, string> = {
  // copy.json
  'Study session': '研究實驗',
  'Allow camera': '允許使用攝影機',
  Leave: '離開',
  'Enter the store': '進入商店',
  Continue: '繼續',
  'Continue anyway': '仍要繼續',
  'Return to survey': '返回問卷',
  'Before you start': '開始之前',
  'This page uses your webcam so you can try on items. Tracking runs on your computer. No video is uploaded or stored on a server.':
    '本頁面會使用你的網路攝影機讓你試戴商品。追蹤運算只在你的電腦上執行，影像不會上傳或儲存在伺服器。',
  "This page uses your webcam and microphone so you can try on items with one other person. Your video and audio are sent to your partner live. They are not recorded or stored.":
    '本頁面會使用你的網路攝影機和麥克風，讓你和另一位夥伴一起試戴商品。你的影像和聲音會即時傳給夥伴，不會被錄製或儲存。',
  "This page uses your webcam so you can try on items with one other person. Your video is sent to your partner live. It is not recorded or stored. The microphone stays off.":
    '本頁面會使用你的網路攝影機，讓你和另一位夥伴一起試戴商品。你的影像會即時傳給夥伴，不會被錄製或儲存。麥克風保持關閉。',
  'What will happen:': '流程：',
  'Watch a short introduction video.': '觀看介紹影片。',
  'Shop in the virtual store for five minutes.': '在虛擬商店體驗五分鐘。',
  "Put the items you want in your virtual shopping cart. This is a simulation: you won't pay anything, so feel free to add whatever you like.":
    '把想要的商品放進虛擬購物車。這是模擬購物，不會真的付錢，想放什麼都可以。',
  'Save highlight clips of your try-ons (optional).': '儲存你試戴的精彩片段（可不存）。',
  'Answer the survey.': '填寫問卷。',
  'Use hand gestures in front of the camera, not your mouse.': '請在攝影機前用手勢操作，不要用滑鼠。',
  'Use your hand, not the mouse.': '請用手，不要用滑鼠。',
  'Face the camera in a well-lit room. Your hands are not needed to continue.': '請在光線充足的地方面向攝影機。這一步不需要用手。',
  'Check the camera': '檢查攝影機',
  'The try-on models could not be loaded. Reload the page, or return to the survey.': '試戴模型無法載入。請重新整理頁面，或返回問卷。',
  'Looking for your face…': '正在尋找你的臉…',
  'Hold still — checking your face.': '請保持不動，正在確認你的臉。',
  'The face check is still unsure. You can continue.': '臉部偵測還不確定，你仍可以繼續。',
  'Face detected': '已偵測到臉部',
  'The camera is blocked. In the address bar, allow the camera for this site, then reload. If you cannot use a camera, please go back to Prolific and return your submission.':
    '攝影機被封鎖了。請在網址列允許此網站使用攝影機，再重新整理。如果無法使用攝影機，請回到 Prolific 退回（return）這次的參與。',
  'No camera was found. Check that a webcam is connected, then reload. If you cannot use a camera, please go back to Prolific and return your submission.': '找不到攝影機。請確認網路攝影機已連接後重新整理。如果無法使用攝影機，請回到 Prolific 退回（return）這次的參與。',
  'This page needs a secure connection (HTTPS) before it can use the camera.': '本頁面需要安全連線（HTTPS）才能使用攝影機。',
  'Open this study in Google Chrome or Microsoft Edge on a laptop or desktop.': '請在筆電或桌機上用 Google Chrome 或 Microsoft Edge 開啟本實驗。',
  'This study runs on a laptop or desktop with a webcam. Phones and tablets cannot continue.': '本實驗需要有網路攝影機的筆電或桌機，手機和平板無法進行。',
  'This study link has a missing or unknown condition code.': '此實驗連結缺少條件代碼，或代碼無法辨識。',
  'This study link uses a pretest setting that is not turned on in this version of the app. Please return to the survey.': '此實驗連結使用的前測設定在本版本未開啟，請返回問卷。',
  'This study link is missing a participant id.': '此實驗連結缺少受試者編號。',
  'This study link has a participant id the app cannot accept.': '此實驗連結的受試者編號無法使用。',
  'Tracking lost — face the camera': '追蹤中斷，請面向攝影機',
  'Nothing yet. Pinch to try an item on.': '還沒有試戴。用捏的手勢試戴商品。',
  'Widen or maximize the window to keep trying items on. The timer is still running.': '請把視窗拉寬或放到最大，才能繼續試戴。計時仍在進行。',
  'Try an item on first. Raise your left hand to change the sunglasses color, your right hand to change the hat color.':
    '請先試戴商品。舉左手換墨鏡顏色，舉右手換帽子顏色。',
  'Try an item on, then pinch the stage to show your look.': '先試戴商品，再捏舞台展示你的造型。',
  'You can keep three clips. Discard one to mark another.': '最多保留三段影片。刪掉一段才能再標記新的。',
  'Partner joined': '夥伴已加入',
  'You will now enter the store for five minutes.': '接下來你將進入商店五分鐘。',
  'A partner will be in the store with you.': '會有一位夥伴和你一起在商店裡。',
  Practice: '練習',
  Spotlight: '聚光燈',
  'Window display': '櫥窗展示',
  'Light show': '燈光秀',
  'Swipe to browse': '揮手瀏覽',
  'With an open palm, swipe left or right. The rail cycles to the next item.': '張開手掌向左或向右揮，商品列會換到下一個。',
  'Pinch to try on': '捏起試戴',
  'Pinch a floating item and release it over your face. A new pair replaces your sunglasses, and a new hat replaces your hat.':
    '捏住商品，移到臉上再放開。新的墨鏡或帽子會取代原本戴的。',
  'One hand changes color': '舉一隻手換顏色',
  'Raise your left hand above your head to change the sunglasses color, or your right hand to change the hat color.': '把左手舉過頭換墨鏡顏色，右手舉過頭換帽子顏色。',
  'Both hands change the light': '舉雙手換燈光',
  'Raise both hands above your head. The store light changes: warm, neutral, cool, bright.': '雙手舉過頭，商店燈光會切換：暖光、自然光、冷光、明亮。',
  'Start the spotlight': '啟動聚光燈',
  'Pinch Spotlight to start it. In a joint store, you and your partner both pinch the same effect within four seconds.': '捏「聚光燈」即可啟動。雙人商店中，你和夥伴要在四秒內捏同一個特效。',
  'Here is the shape of the gesture. Copy it in front of the camera, then try again.': '這是手勢的樣子。請在攝影機前照著做，再試一次。',
  'Save highlight clips': '儲存精彩片段',
  'You can save up to three short clips to this computer. Nothing is uploaded. Saving is optional.': '你可以把最多三段短片存到這台電腦，不會上傳。是否儲存可自行決定。',
  'You did not mark a clip in the store. You can still save one of these moments, or continue without saving.': '你在商店中沒有標記片段。仍可儲存以下其中一段，或不儲存直接繼續。',
  'These are the moments you marked. Save the ones you want to keep.': '這些是你標記的片段，請儲存想保留的。',
  'Save to this computer': '存到這台電腦',
  Saved: '已儲存',
  Discard: '刪除',
  Clip: '片段',
  'Returning to the survey…': '正在返回問卷…',
  'Session complete': '實驗完成',
  'The survey link was not included. Download the session log and follow the instructions you were given.': '連結中沒有問卷網址。請下載實驗紀錄，並依照收到的說明操作。',
  'Download session log (JSON)': '下載實驗紀錄（JSON）',
  'Continue to survey': '前往問卷',
  'If you are still here, use the button below.': '如果頁面沒有跳轉，請按下方按鈕。',
  'This session is already finished': '本次實驗已經完成',
  'You can return to the survey. Starting the store over in this tab is turned off so the same session is not repeated by accident.':
    '你可以返回問卷。為避免重複進行，這個分頁無法重新開始商店。',
  'Nice. That gesture is in.': '很好，這個手勢完成了。',
  'Try on sunglasses first.': '請先試戴墨鏡。',
  'Try on a hat first.': '請先試戴帽子。',
  'How to shop with your hands': '如何用手勢購物',
  'Watch the video. It shows every gesture you will use.': '請觀看影片，裡面示範所有會用到的手勢。',
  'Watch again': '再看一次',
  'Continue appears when the video ends.': '影片播完後會出現「繼續」。',

  // prompts.json and partner-script.json
  'Browse the rails and try items on.': '瀏覽商品列並試戴商品。',
  'Change a color and the store lighting.': '換一個顏色，並改變商店燈光。',
  'Create a look with the special effects.': '用特效打造你的造型。',
  'Join your partner when prompted.': '看到提示時和夥伴一起做。',
  'Show your look on the stage.': '在舞台上展示你的造型。',
  'You have 30 seconds left.': '剩下 30 秒。',
  'Your partner is raising one hand — join them to shine the spotlight.': '夥伴舉起一隻手，一起做來打開聚光燈。',
  'Your partner is raising both hands — join them to start the light show.': '夥伴舉起雙手，一起做來啟動燈光秀。',
  'Your partner is pinching an item — join them to open the window display.': '夥伴正在捏商品，一起做來打開櫥窗展示。',

  // session.json
  Partner: '夥伴',
  Neutral: '自然光',
  Warm: '暖光',
  Cool: '冷光',
  Bright: '明亮',

  // catalog.json: styles
  Aviator: '飛行員款',
  Wayfarer: '經典粗框款',
  Rectangle: '長方框款',
  Round: '圓框款',
  'Cat-eye': '貓眼款',
  Square: '方形款',
  Western: '牛仔帽',
  Newsboy: '報童帽',
  Cap: '棒球帽',
  'Bucket hat': '漁夫帽',
  Beanie: '毛帽',
  Beret: '貝雷帽',
  // catalog.json: colors
  Black: '黑色',
  'Black metal': '黑色金屬',
  Brown: '棕色',
  'Brown tweed': '棕色毛呢',
  Burgundy: '酒紅色',
  Charcoal: '炭灰色',
  Cream: '米白色',
  Gold: '金色',
  Green: '綠色',
  Grey: '灰色',
  'Grey tweed': '灰色毛呢',
  Khaki: '卡其色',
  Navy: '海軍藍',
  'Navy tweed': '海軍藍毛呢',
  Olive: '橄欖綠',
  Silver: '銀色',
  Tan: '淺棕色',
  Tortoise: '玳瑁色',

  // end page
  'Take survey': '填寫問卷',
  'The survey link has not been added yet.': '問卷連結尚未設定。',
  'Thank you! Now please take the survey.': '謝謝！接下來請填寫問卷。',
  'The store part is done. Press the button to answer a short questionnaire.': '商店的部分已經完成，請按下方按鈕填寫簡短問卷。',
  // highlight clips
  'We picked your best moments from the store: 8-second clips with your try-ons and effects. Save the ones you want to keep. Saving is optional.':
    '我們從你在商店裡的過程挑出精彩時刻：每段 8 秒，都有你試戴的商品或特效。想保留的請按儲存，也可以不存。',
  'You did not try anything on or start an effect, so there are no highlight clips.': '你沒有試戴商品，也沒有啟動特效，所以沒有精彩片段。',
  // cart page
  'Shopping cart': '購物車',
  'Would you like to buy any of these? Pinch a color, then pinch a product and drop it in the cart. Add as many as you like.':
    '想買哪些商品嗎？先捏選顏色，再捏住商品拖進購物車。想買幾件都可以。',
  'Your cart': '你的購物車',
  'Buy these': '購買',
  'Buy nothing': '都不買',
  'Your cart is empty. Drop products here.': '購物車是空的，把商品拖到這裡。',
  // session.ts and effects
  'Pinch Spotlight to start it.': '捏「聚光燈」即可啟動。',
  'Pinch Spotlight. Your partner pinches it too, within four seconds.': '捏「聚光燈」，夥伴也要在四秒內捏它。',
  Pinch: '捏',
  'Both pinch': '兩人一起捏',
  Matched: '配對成功',
  'Pinch to stop': '再捏一次停止',
  'Finish shopping': '結束體驗',
  'Partner picked': '夥伴已選',
  'Waiting for partner': '等待夥伴',
  'Missed — pinch it together again': '沒對上，請再一起捏一次',
  'Left hand: color': '舉左手換顏色',
  'Right hand: color': '舉右手換顏色',
  'Have a room code from your partner? Join their room:': '有同伴給的房間代碼嗎？輸入後加入他的房間：',
  'Join room': '加入房間',
  'Microphone unavailable. Connect a microphone or allow microphone access in your browser, then try again.': '無法使用麥克風。請接上麥克風，或在瀏覽器中允許麥克風權限，再試一次。',
  'That code does not look right. Room codes are 4 to 12 letters or numbers.': '代碼格式不對。房間代碼是 4 到 12 個英文字母或數字。',
  'That is already your room. Send the link above to your partner.': '這就是你目前的房間，請把上方連結傳給同伴。',
  'Waiting for your partner to join. The store opens when you are both here.': '正在等同伴加入，兩個人都到了，商店才會開始。',
  'Waiting for your partner…': '正在等待同伴',
  'Your mic seems silent — check your microphone': '麥克風似乎沒有聲音 — 請檢查麥克風',
  'End the experience?': '確定要結束體驗嗎？',
  'You will go to the shopping cart.': '接下來會進入購物車。',
  'Cancel': '取消',
  'Yes, end': '確認結束',
  'Back to the store': '返回商店',
  'Hold your hand up for 1 second': '手舉高停留 1 秒',
  'Your partner has finished. You can end too.': '夥伴已結束。你也可以按結束體驗。',
  'Mic off: pinch to turn on': '麥克風關（捏住它打開）',
  "Partner's mic is off": '同伴的麥克風關著',
  'Copy link': '複製連結',
  'Copy room link': '複製房間連結',
  'Send this room link to your partner.': '請將這個房間連結傳給同伴。',
  Copied: '已複製',
  'Select the link and copy it': '請選取連結後複製',
  'Waiting for your partner. Send them this link:': '等待夥伴加入，請把這個連結傳給對方：',
  'Not connected yet. Your partner must open this same link (it contains the room). Opening the survey link again starts a different room, so microphones, emoji, and effects will not cross.':
    '還沒連上。夥伴必須打開這個同一個連結（裡面有房間代碼）。再打開一次問卷連結會進到另一個房間，麥克風、表情符號和特效都傳不過去。',
  'Connecting…': '連線中…',
  Connected: '已連線',
  'Partner disconnected. Reconnecting…': '夥伴已斷線，重新連線中…',
  'This room already has two people.': '這個房間已經有兩個人了。',
  'Mic on': '麥克風開',
  'Connect voice': '連接語音',
  'Your participant code (copy it back into Prolific):': '你的受試者代碼（請複製並回填到 Prolific）：',
  'Copy': '複製',
  'The same code is already filled in as the first question of the survey.': '問卷第一題也會自動帶入同一個代碼。',
  'Your Prolific ID': '請輸入你的 Prolific ID',
  'Please enter your Prolific ID first.': '請先輸入你的 Prolific ID。',
  'The store part is done. The questionnaire opens in a moment. If it does not, press the button.': '購物體驗已完成，問卷即將自動開啟；如果沒有開啟，請按下方按鈕。',
  'Partner has not connected voice yet': '同伴尚未連接語音',
  'Mic off': '麥克風關',
  Speaking: '說話中',
  'Say something — the bar should move': '說一句話，這條應該會跳動',
  'Meter: running': '音量表：運作中',
  'Meter: suspended — tap the page': '音量表：暫停 — 請點一下畫面',
  'Meter: not started': '音量表：尚未開始',
  Microphone: '麥克風',
  'This input often stays silent. Choose your headset or built-in microphone.': '這個輸入常常沒有聲音。請改選耳機或內建麥克風。',
  'Your microphone is silent. Choose another microphone.': '你的麥克風沒有聲音。請改選另一個麥克風。',
  You: '你',
  'Partner: not connected': '同伴：尚未連線',
  'Partner: connecting': '同伴：連線中',
  'Partner: connected': '同伴：已連線',
  'Make sure your partner opened the same room code.': '請確認同伴打開的是同一個房間代碼。',
  'Hear partner?': '聽得到同伴嗎？',
  'Yes, I hear them': '聽得到',
  'No, I hear nothing': '聽不到',
  'Partner voice 🔊': '同伴聲音 🔊',
  'Recorded: you can hear your partner.': '已記下：你聽得到同伴。',
  'Recorded: you cannot hear your partner.': '已記下：你聽不到同伴。',
  'If you are in the same room, echo cancellation can quiet the voice. It stays on. Speak close to your own phone.':
    '如果兩支手機在同一個房間，回音消除可能把聲音消掉。這項功能會保持開啟。請靠近自己的手機說話。',
  'Swipe browses · Pinch tries on · Drag a worn item off to remove it · Left hand: glasses color · Right hand: hat color · Both hands light':
    '揮手瀏覽 · 捏起試戴 · 把戴著的商品拖走即可移除 · 左手：墨鏡顏色 · 右手：帽子顏色 · 雙手：燈光',
  'Try on': '試戴',
  Color: '換色',
  Previous: '上一個',
  Next: '下一個',
  'First try-on': '第一次試戴',
  'First special effect': '第一次特效',
  'First look on the stage': '第一次上舞台展示',
  'Clip preview is unavailable.': '無法預覽此片段。',
  'No clips yet.': '還沒有片段。',
  'Session ended': '實驗已結束',
  'Cannot continue': '無法繼續',
  'Important: How to get paid': '重要：如何獲得報酬',
  'You must complete and submit the survey. After you submit it, you will see a link back to Prolific and a completion code. Click the link, or paste the code into Prolific, so we can approve your payment. If you skip this step, you will not be paid.':
    '你必須填完並送出問卷。送出後會看到回到 Prolific 的連結和完成代碼。請點連結，或把代碼貼到 Prolific，我們才能核准付款。沒有完成這一步，將無法獲得報酬。',
  'You did not try on any item with your hands in front of the camera, so the survey is not available. Please go back to Prolific and return this study.':
    '你在鏡頭前沒有用手試戴任何商品，所以不能填寫問卷。請回到 Prolific 退回（return）這份研究。',
  'You did not try on any item with your hands in front of the camera, so the survey is not available for you. Your friend will not receive a bonus for your part. Thank you for your time.':
    '你在鏡頭前沒有用手試戴任何商品，所以你不能填寫問卷，你的朋友也不會因為你這部分拿到獎金。謝謝你撥空參加。',
  'You did not try on any item with your hands, so the survey is not available. Please return your submission on Prolific.':
    '你沒有用手試戴任何商品，所以不能填寫問卷。請到 Prolific 退回這份研究。',
  'We could not see your face on the camera for 1 minute, so the study cannot continue. Please go back to Prolific and return your submission.':
    '攝影機 1 分鐘內都沒有偵測到你的臉，所以實驗無法繼續。請回到 Prolific 退回（return）這次的參與。',
  "Your partner's camera could not be used, so the study cannot continue. Please go back to Prolific and return your submission.":
    '你的同伴的攝影機無法使用，所以實驗無法繼續。請回到 Prolific 退回（return）這次的參與。',
  'Simulation mode: the camera stays off.': '模擬模式：攝影機保持關閉。',
  'Simulation mode: no camera': '模擬模式：無攝影機',
  'Room': '房間',
  'The study files could not be loaded.': '實驗檔案無法載入。',
  // Highlight clips by email (bilingual two-person sites, session.clipEmail)
  'We picked your best moments from the store: 8-second clips with your try-ons and effects. Tick the ones you want, type your email, and we will send them to you. This is optional.':
    '我們從商店挑了你的精彩片段：每段 8 秒，有你的試戴和特效。勾選想要的片段、填寫你的 email，我們會把影片寄給你。是否寄送可自行決定。',
  'Email your highlight clips': '把精彩片段寄給自己',
  'Your email': '你的 email',
  'Send to my email': '寄到我的 email',
  'Choose this clip': '選這段',
  'Chosen ✓': '已選 ✓',
  Sent: '已寄出',
  'Choose at least one clip.': '請至少勾選一段。',
  'Check the email address.': '請確認 email 是否正確。',
  'Sending…': '寄送中…',
  'Sent. Check your inbox (and the spam folder).': '已寄出，請到收件匣查看（也看看垃圾郵件）。',
  'Could not send. Try again, or press Continue.': '寄送失敗，請再試一次，或按「繼續」。',
  "The ticked clips are sent from the research team's email. Your email address is used only to send them and is not kept with the study data.":
    '勾選的片段會由研究團隊的信箱寄出。你的 email 只用來寄這封信，不會和研究資料一起保存。',
};

/** English-only sites: IH, IL, JL and the English joint standard site (JH-EN). Only JH keeps both languages. */
export const ENGLISH_ONLY_CONDS: ReadonlySet<string> = new Set(['IH', 'IL', 'JH-EN', 'JL']);

let englishOnly = false;

/** Turn English-only display on or off. Call before the config loads, since copy.json is translated at load time. */
export function setEnglishOnly(on: boolean): void {
  englishOnly = on;
}

export function isEnglishOnly(): boolean {
  return englishOnly;
}

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

/** True when a line holds Chinese characters (the second line of a bilingual pair). */
export function hasChinese(text: string): boolean {
  return CJK.test(text);
}

/** "English\n中文" when a translation exists, otherwise the English text unchanged. */
export function bi(en: string): string {
  if (englishOnly) return en;
  const zh = ZH[en];
  return zh ? `${en}\n${zh}` : en;
}

/** Same text on one line, for tight spots: "English 中文". */
export function biInline(en: string): string {
  if (englishOnly) return en;
  const zh = ZH[en];
  return zh ? `${en} ${zh}` : en;
}

/** Translate every string in a config object, except keys listed in `skip` (ids such as tutorialSteps[].gesture and handNotMouse.conds). */
export function biDeep<T>(value: T, skip: ReadonlySet<string> = new Set(['gesture', 'conds'])): T {
  if (typeof value === 'string') return bi(value) as T;
  if (Array.isArray(value)) return value.map((entry) => biDeep(entry, skip)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = skip.has(key) ? entry : biDeep(entry, skip);
    }
    return out as T;
  }
  return value;
}

/** Join several English phrases into one bilingual line pair: "A B\n甲乙". */
export function biJoin(parts: string[]): string {
  const en = parts.filter(Boolean).join(' ');
  if (englishOnly) return en;
  const zh = parts.filter(Boolean).map((part) => ZH[part] ?? '').join('');
  return zh ? `${en}\n${zh}` : en;
}

/** Item or color name for display: "Aviator 飛行員款" on one line. */
export function biName(en: string): string {
  return biInline(en);
}
