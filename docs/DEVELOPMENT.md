# 開發說明

這個專案採用快速迭代：小步提交，直接推到 `main`，由 CI 在推送後把關。

和 AI 代理一起開發時的共用規則在 [AGENTS.md](../AGENTS.md)：踩過的坑、怎麼避免，和哪個工具會檢查。

## 資料夾

| 資料夾或檔案 | 內容 |
| --- | --- |
| `app/` | 工作台的 Python 程式。從 `noctq_board.py` 開始執行 |
| `board_ui/` | 網頁：HTML、CSS、JavaScript 與畫風預覽圖 |
| `comfy_nodes/` | 讓 ComfyUI 看得到執行中工作的小模組 |
| `tools/` | 個別執行的程式：訓練畫風、比較畫質、掃描個人資料、檢查 repo 有沒有漏登記、擋下代理的危險指令、檢查測試環境、查訓練進度、手機的測試頁 |
| `tests/` | 自動測試與模擬的 ComfyUI |
| `docs/` | 說明文件 |
| `Start-`、`Restart-`、`Update-`、`Setup-NoctQ.ps1` | 啟動、重啟與停止、從 GitHub 更新、安裝檢查 |
| `Start-Test.ps1` | 啟動測試環境，見[建立測試環境](#建立測試環境) |
| `models.json` | 模型清單：來源、大小、SHA-256 |

這些由電腦產生，Git 會忽略：`noctq.local.json`（設定）、`board-history.sqlite3`（歷史）、`references`（參考圖）、`styles`（自訂畫風）、`style-training`（訓練圖）、`measured`（量好的手腳座標）、`training-asked`（訓練時問模型的過程）、`backup`（備份的設定）、`phone.json`（從手機連線的開關）、`logs`、`cache`。更新程式不會動到它們。

## 一次修改的流程

1. 只改一件事。
2. 執行和修改有關的測試，和 `python tools/check_repo.py`。
3. 掃描個人資料。
4. 提交並推送。
5. 看 CI 結果。失敗時，下一個提交就修好它，或還原造成失敗的提交。

## Page spacing

Choose the distance by how closely the two things belong together. The scale
is in `:root` in `board_ui/board.css`. Use the same values in every window.

| Token | CSS px | Where to use it |
| --- | ---: | --- |
| `--s1` | 4 | An icon and its word inside a control, or a title and its short explanation |
| `--s2` | 8 | Buttons, chips, tabs or thumbnails in a row or grid, a label and its field, or rows in a list |
| `--s4` | 16 | Between settings, from text to its actions, and around the main action. On a phone, also at the page sides and inside windows, sheets, cards and panels |
| `--s5` | 24 | Between sections. On a computer, also at the page sides and inside windows |
| `--s6` | 32 | Only between large parts of an otherwise empty page |

Three exceptions have names and a comment beside the scale.

| Token | CSS px | Why |
| --- | ---: | --- |
| `--join` | 2 | A narrow seam keeps the parts of a joined switch together |
| `--wall-gap` | 2 | A narrow seam keeps the pictures on the wall large |
| `--in` | 12 | Side padding inside a button or field when 16 px would leave too little room at 360 px |

- Set `gap` on the parent and use its padding for the outside edges. Hiding a
  child should remove its space too. Use the scale for any remaining margins.
- Keep separate controls at least 8 px apart. Use one gap for both axes so
  a wrapped row keeps the same spacing. Center controls on one line and match
  their heights. `--control` is 48 px for a coarse pointer and 40 px otherwise.
  A row whose controls already share a height can keep it.
- Leave at least 16 px on every side of the main action, including the space
  to the edge of its bar. Check the row above it when it wraps.
- On short screens the new picture sheet uses 8 px list rows. Use the same
  compact list when extra batch choices need another row. Keep 16 px free
  above the action by adding the missing space inside its footer.
- Align the title and close button, fields, lists, tabs and footer to the
  same two edges. Reuse their shared rules in `board.css`. For page and window
  padding, `--side` is 16 px for a coarse pointer or a width up to 820 px,
  and 24 px otherwise. Add the safe area to the spacing, for example
  `padding-bottom: calc(var(--side) + env(safe-area-inset-bottom))`.
- When JavaScript places pictures or controls, read the token from the
  computed style. If a distance needs to change, update the shared rule and
  explain why.

Run `node --test tests/spacing.test.cjs` to catch pixel values written directly
in gap, margin or padding declarations, including in calculations. Run
`python -s -B tests/test_page.py PageTest.test_gaps` to check visible neighbours
at 412×836, 360×740, 412×836 with 130% text, 844×390 and 1440×900.
Set `NOCTQ_PAGE_SHOTS` to an output folder for a screenshot and a JSON file
of measurements per screen. Look at the pictures too. The space around a
letter or icon can make equal boxes look uneven.

Three more rules keep the main page usable. The page tests check the first two on every phone size and with larger type:

- The box that somebody writes in shows many lines of words: nine at 412 x 836, five at 360 x 640, also while the keyboard is open. Buttons, chips and the shelf of pictures give way first. See `room` in `tests/page/flows.mjs`.
- Nothing that can be pressed is covered, cut or smaller than 36 px. See `SMALL` and `OVERLAPS` in `tests/page/phones.mjs`.
- A box that scrolls up and down has `touch-action: pan-y pinch-zoom` when a sideways swipe does something there. Without it the browser takes the swipe and goes back a page.

## Shared parts of the windows

`board_ui/parts.css` holds what the windows are made of. A window names the part
and does not draw it again.

| Part | Class | Use it for |
| --- | --- | --- |
| Card of settings | `.rows` with `.line` | One thing on each line: its name at the left, its value at the right |
| Text in a card | `.rows > .field` | A field without a box of its own |
| Switch | `.on-off` with `input.toggle` | One thing that is on or off |
| Tick | `input[type=checkbox]` without `toggle` | Some out of a list |
| List to choose from | `select` | It opens the same way everywhere. `plain-select` is the one without a box |
| Fold | `details.more`, `details.fold` | One line, or a part of a page, that opens |
| Quiet button | `.text-action.button` | What can be done besides the main thing |
| Empty place | `.empty` | A sign, what it means, and one button that helps |
| Reading | `.blanks` | Grey blocks while a list is read |

A window begins with its name, and its × is at the right of the name.
`tests/parts.test.cjs` checks the switch, the fold and the head of every window.
A window that has to be different is named there with the reason.

## 測試

以下指令在專案資料夾執行。請用裝有 aiohttp、Pillow、numpy 的 Python 3.13。

```powershell
python tests/run_all.py
```

```powershell
python tools/check_repo.py --syntax
```

```powershell
node --test "tests/*.test.cjs"
```

- `check_repo.py` 找忘了一起改的地方：新的網頁檔案沒有登記、設定沒有說明、文件的連結失效、測試可能連到日常環境、流程沒有登記。加上 `--syntax` 會用 Node 檢查 `board_ui/` 的每一個 JavaScript 檔，所以新增檔案時不用再改這份文件。整套測試也會執行這些檢查。
- 測試不需要模型、GPU 或執行中的服務。
- 測試只用自己產生的假資料，不使用真實圖片、提示詞或歷史紀錄。
- `run_all.py` 會平行執行全部 Python 測試。後面加上名稱的一部分，就只執行符合的測試，例如 `python tests/run_all.py lease`。第一行會寫出正在測試哪個資料夾、分支和提交。
- 失敗的測試不超過 6 組時，最後會單獨再跑一次。單獨跑會過的標成 `UNSTEADY`，表示當時電腦太忙，或那個測試沒有等到該等的事。再失敗的才算失敗。重跑超過 2 分鐘就不再重跑下一組，剩下的算失敗。在 GitHub Actions 上，`UNSTEADY` 會顯示成警告。
- 測試的設定要寫明每一個位址。少寫一個，或寫到日常環境的埠，`tests/alone.py` 的 `own_ports()` 會停下來說是哪一個。測試自己寫設定檔時，也要經過它。
- 需要服務的測試會啟動真的工作台，搭配模擬的 ComfyUI（`tests/fake_comfy.py`）。埠由系統分配，資料放在暫存資料夾。
- 請在 Windows 執行。GPU 租約使用 Windows 的檔案鎖。
- 網頁的流程各開一個無畫面的瀏覽器。整台電腦同時最多開「核心數除以 4」個，至少 4 個，所有工作樹一起算。名額是暫存資料夾裡的鎖檔（`noctq-test-browsers`），滿了就等，等待不算進流程的時限。`run_all.py` 在等名額的時候，會先做不用瀏覽器的測試。多人共用的電腦要改數量，就在那個資料夾的 `room` 檔寫一個數字，正在等的測試也會照新的數量。環境變數 `NOCTQ_TEST_BROWSERS` 會蓋過它，只用在自己一個人的電腦，例如 CI。
- 測試結束、逾時、被中斷或被砍掉時，它開的瀏覽器、node 和服務都會一起結束（`tests/programs.py`）。新的測試要開程式時，請用 `Together().run()` 或 `lab.py` 的 `Service`。流程執行期間，自己開的程式若優先權比測試低，會提到和測試一樣，不然電腦忙時它們會停住很久。
- 網頁的流程也要能從手機用。先設環境變數 `NOCTQ_PAGE_AWAY=1`，再執行 `python tests/run_all.py test_page`，每個流程就會改走 HTTPS 的 tailnet 網址，中間經過仿照 Tailscale Serve 的代理（`tests/page/serve.mjs`）。發布前做一次，可以找出只在電腦本機有效的地方。
- 流程偶爾失敗時，設環境變數 `NOCTQ_PAGE_SLOW=4` 再執行，那個分頁的處理器就會慢四倍，不影響電腦上的其他工作。
- `node --test tests/` 在 Node 22 會失敗，請用上面的寫法。

## 推送前掃描個人資料

```powershell
python tools/scan_private.py --untracked --commits
```

掃描器檢查 Git 即將公開的內容，也就是已加入暫存區的版本。它只列出檔名、行號和規則名稱，不顯示命中的內容。

| 參數 | 用途 |
| --- | --- |
| `--untracked` | 也檢查尚未加入 Git 的新檔案 |
| `--commits` | 也檢查提交的作者、信箱和訊息 |
| `--require-words` | 沒有個人字詞清單就視為失敗，第一次公開前請使用 |

請在主資料夾的根目錄建立 `.private-words.local`，一行寫一個不能公開的字詞，例如姓名、帳號、私人資料夾名稱。Git 會忽略這個檔案。在其他工作樹掃描時，也會用主資料夾的這一份。CI 沒有這份清單，所以個人字詞只能在本機攔下。最新提交的 GitHub 帳號名可以出現在檔案裡，例如授權聲明與 repo 網址，因為它本來就是公開的。姓名單獨出現仍會被擋下。

用 `--commits` 掃描、沒有命中，而且修改都已經提交時，掃描器會在 Git 的資料夾記下最新的那個提交。AI 代理推送前，hook 會看這個記錄。所以要先提交，再掃描，再推送。

掃描的限制：

- 它檢查目前的檔案內容，不檢查舊提交裡的檔案內容。
- 它無法辨識所有個人資料。推送前仍要自己看過差異。
- 憑證一旦推送過，就要當成已外洩並更換，只刪除檔案不夠。

提交信箱請使用 GitHub 提供的 noreply 地址，可以在 [Email 設定頁](https://github.com/settings/emails) 查到。

## CI

[ci.yml](../.github/workflows/ci.yml) 在推送到 `main` 和開 pull request 時執行。依序是個人資料掃描、Python／PowerShell／JavaScript 語法檢查，以及全部測試。

CI 的電腦沒有 GPU，也沒有 `python_embeded`。它使用 Python 3.13，並安裝固定版本的 aiohttp、Pillow、numpy。

CI 不能驗證生圖品質、速度和 GPU 記憶體用量。這些要在有模型的電腦上確認。

## 建立測試環境

測試環境是另一個獨立的資料夾，和日常使用的環境分開。預設以 CPU 執行 ComfyUI，用來測試介面和流程。要用真模型生圖時，把 `sandbox` 的 `use_gpu` 設成 `true`，並在 `allowed_files` 列出可以讀取的模型檔。

1. 把專案複製到新的資料夾。
2. 在該資料夾放一份獨立的 ComfyUI（`ComfyUI`）和 Python（`python_embeded`）。請複製檔案，不要用捷徑或連結。
3. 建立 `noctq.local.json`。埠和日常環境不同，並啟用 `sandbox`：

   ```json
   {
     "environment": "test",
     "label": "TEST",
     "board_port": 18212,
     "comfy_url": "http://127.0.0.1:18222",
     "ollama_url": "http://127.0.0.1:18223",
     "basalt_url": "http://127.0.0.1:18224",
     "ollama_autostart": false,
     "gpu_lease_dir": "cache/gpu",
     "sandbox": { "enabled": true, "blocked_paths": [], "extra_ports": [] }
   }
   ```

   在 `blocked_paths` 填入日常環境的資料夾，測試程式就會拒絕開啟那裡的檔案。

4. 啟動測試環境：

   ```powershell
   .\Start-Test.ps1
   ```

`sandbox` 能防止程式誤用日常環境的資料，但不是安全邊界。需要強制隔離時，請用另一個 Windows 帳號或虛擬機。

### 手機的測試頁

```powershell
.\Start-Test.ps1 -Preview
```

它只啟動兩樣東西：測試環境的 ComfyUI，和 `tools/preview.py`。後者用另一份程式和另一份資料開一個工作台，結束了就再開。已經在執行的會保留，所以可以重複執行。

| 選項 | 預設 | 內容 |
| --- | --- | --- |
| `--code` | `cache/live` | 要執行的程式，通常是一個工作樹 |
| `--data` | `cache/live-data` | 它的圖片、歷史、設定和記錄 |
| `--port` | `18213` | 測試頁的埠 |
| `--label` | `測試版` | 顯示在網頁上的名稱 |

選項寫在 `-Preview` 後面，例如 `.\Start-Test.ps1 -Preview --port 18214`。

- 設定從測試環境的 `noctq.local.json` 來，每次啟動都重寫成資料夾裡的 `settings.json`。
- 換了程式之後，結束那個工作台的程序就好。約 2 秒後它會用新的程式再開。
- 要停掉，就在資料的資料夾放一個叫 `stop` 的檔案。刪掉它之前都不會再開。
- 連續三次都在 20 秒內結束，它就放棄，並寫出最後一行錯誤。
- 記錄在兩個地方：`logs/preview.out.log` 和 `preview.err.log` 是開關的經過，資料夾裡的 `board.log` 是工作台自己的記錄。
- 它不用日常環境的埠。設定裡有任何一個是 18188 到 18191 或 18886，就不會啟動。
- 重啟日常環境不會動到它。重啟測試環境時，它的 ComfyUI 會跟著重啟。

## 主要機制

下面的 `noctq_` 檔案都在 `app/`。

| 機制 | 檔案 | 重點 |
| --- | --- | --- |
| 分層的視窗 | `board_ui/board.js` 的 `layered()`、`board_ui/board.css` 的 `.layers`、`settings.css` | 三層：左邊的組名清單、一組的內容、組內收起來的 `.fold`。寬的視窗把清單和內容並排，手機先看清單再進去。組名、組內標題、說明各有固定的字級（20、15、14），共用同一套 class，不要替某一組另外寫樣式。組裡有問題時用 `tell()` 寫在組名下面，開啟視窗的按鈕也會出現黃點 |
| 模型的清單 | `noctq_needs.py`、`board_ui/models.js` | `every()` 列出設定檔裡的每個模型，和訓練前的檢查用同一套判斷。只讀檔頭和大小，不載入模型。`GET /api/models` 另外附上每個訓練選了哪些。用在哪裡、有沒有占著顯示卡，由網頁照現在的選擇和 `/api/gpu-status` 算出來 |
| 每一步和它的模型 | `noctq_steps.py`、`board_ui/steps.js`、`steps.css` | 見下面的[步驟和模型](#步驟和模型) |
| 畫質與尺寸 | `noctq_sizes.py` | 三段畫質（`draft`、`quality`、`ultra`）與七種比例的唯一來源。網頁從 `/api/options` 讀取。改圖加了別的圖時，`options.helper_size` 決定成品多大：`original` 跟著底圖，是預設。`small` 比較小也比較快，是以前的尺寸。沒有這一欄的是舊工作，重畫時照舊的尺寸 |
| 短句補寫 | `noctq_expand.py` | 給文字模型的指示、過濾與拒絕語的判斷都在這裡 |
| 助手 | `noctq_helper.py` | 內建文字模型與大模型用同一個介面，`noctq_ollama.py` 只負責連線。Basalt 的模型由它轉給 `noctq_basalt.py`，別的程式不用知道是哪一個引擎 |
| 同時處理多張訓練圖 | `tools/train_style.py` 的 `prepare()`、`Desk`、`Work` | `prepare()` 只在主執行緒挑下一張、記錄結果。每張圖有自己的執行緒和 `Work`，提示、警告、時間都放在裡面，不放模組的全域變數。執行緒裡用 `in_work` 找到自己的 `Work`，要告訴網頁的話一律用 `show()`，不要直接 `training.note(text=…)`。寫進共用檔案的函式要加 `training.guarded`。只有 `noctq_helper.at_once()` 大於 1 的模型才會走這條路，其他的都在主執行緒一張一張做 |
| 思考強度 | `noctq_effort.py`、`board_ui/board.js` 的 `effortChoice()` | 每個大模型有哪些強度，由引擎自己說：Ollama 的 `/api/show`、Basalt 的 `/v1/models`。說過的存在資料夾的 `thinking.json`，刪掉會再問。`[]` 是沒有得選，`null` 是還沒問過。送出的 `think` 不在清單裡時，當作沒有選。沒有選時送的內容和以前一樣。思考有自己的 token（`ROOM`）和秒數（`TIME`），不會擠掉回答。工作裡的每一題由 `noctq_helper.thinking()` 帶著，所以中間的程式不用多傳參數。訓練另外記在 `描述思考` 和 `檢查思考`，新訓練的預設在 `style-training/新的訓練.json` |
| 其他程式的對話 | `noctq_gateway.py` | `/ollama/` 底下的請求原樣轉給 Ollama 或 Basalt。會載入模型的請求先拿 GPU 租約，等候時每 5 秒回一行註解，對方才不會逾時 |
| 影片 | `noctq_video.py`、`board_ui/video.html`、`video.js`、`video.css` | 獨立的一頁，不載入主頁的程式。每支影片一個資料夾，在 `data/videos/`，進度記在 `about.json`。大的尺寸先做小的，再放大潛在影像、補細節，所以「試看」就是「做成大的」的第一段。引擎剛停下別的工作時會等它，最多 60 秒 |
| 網頁上的對話 | `noctq_talk.py`、`board_ui/talk.js` | `POST /api/talk` 的回覆是一行一個 JSON：先說在等什麼，再逐字送出回答。Basalt 的回答由 `noctq_basalt.write()` 轉成和 Ollama 一樣的格式。網頁送出的每一題都帶一個 `id`，連線斷了也會繼續寫。網頁用 `GET /api/talk/{id}` 接回全部的回答，用 `POST /api/talk/{id}/stop` 停止。同一個 `id` 再送一次也是接回，不會重問。打岔的那一題用 `instead` 列出它取代的 `id`，工作台會先停掉它們。模型正在載入時先等它載完，才不會從頭再載一次。寫好的回答在記憶體裡留一天，工作台重新啟動就沒有了。每 5 秒至少有一行，超過 16 秒沒有聲音，網頁就重新連線。沒有帶 `id` 的問題，斷線就結束。模型在載入途中結束時，會自動再試一次。對話只存在瀏覽器的 IndexedDB，伺服器不寫進檔案或紀錄檔。網頁每次只寫入一題，兩個分頁才不會蓋掉對方。前一題的分頁重新載入或關掉時，由問下一題的分頁先接回它的回答，再送出下一題。按「再問一次」時，舊的回答留在那一題的 `earlier`，新的第一個字到了才拿掉 |
| 診斷一組圖 | `board_ui/diagnose.js`、`noctq_talk.py` 的 `shot()` | `castOf()` 把一組圖排成第 1、2、3 張，另外有起始圖 `0`、已經不在這組的底圖 `B5` 和參考圖 `R3`。`askText()` 寫出送給模型的全文，設定的名稱和值取自網頁本身。網頁只送圖的編號 `{id, of, tag, area}`，`shot()` 在伺服器縮小圖片，並在上方加一條寫著編號的黑條，因為兩個引擎都把圖放在文字前面。`nextOf()` 在回答裡找第一行是「底圖：第 3 張」的程式碼區塊，舊對話裡的「底圖：版本 3」也算，格式不對時也盡量找：簡體字、英文、國字數字，以及中間夾著「提示詞：」都算。模型換了新的寫法時，先在 `ui-logic.test.cjs` 加一個例子，再改 `baseOf()`。`board.js` 的 `takeNext()` 把文字和底圖一起放進輸入框，並拿掉舊草稿的參考圖和延伸範圍。按鈕在圖片那一排的「⋯」裡（`#canvasDiagnose`）。沒畫成的工作也有這個「⋯」，裡面只有「詳細」和「診斷」。等待中的診斷記在 `talk.js` 的 `waits`，所在的分頁握著 `noctq.waits.<題號>` 這個鎖。網頁重新載入時，`pickUp()` 會找回沒有人握著的，再送出去 |
| 對話放不下時 | `board_ui/room.js`、`noctq_talk.py`、`noctq_basalt.too_long()` | 送出前先估算 token，見[對話能讀多少](#對話能讀多少) |
| 沒有排隊的程式 | `noctq_live_status.py` | 向 `other_ollama_url` 查詢已載入的模型。其他程式沒有名稱，只在租約空著而且顯存仍超過 `gpu_admission_mib` 時算數。只提醒，不擋工作 |
| 延伸畫面 | `noctq_extend.py` | 算出畫布大小，並把原圖的像素貼回去 |
| 送進模型的文字 | `noctq_comfy.py` | 送出前回報節點裡的文字，存成該筆工作的 `options.sent` |
| 伺服器端批次 | `noctq_board.py` | 送出時帶 `count`。每張圖是一筆獨立的工作，前一張結束後才送下一張。有一張失敗時，後面的照樣畫，`last_batch` 的 `failed` 是失敗的張數，`reason` 是最後一次失敗的原因。只有人按停止、工作台關閉，或 ComfyUI 缺模型檔或節點（`noctq_comfy.Refused`），才會提早結束。`done` 是畫好的張數，檢查成品時才按停止的那張也算。`group` 是這批圖的 `batch` 欄，通常和 `id` 一樣。還沒開始就拿掉的一批再補畫時，張數和固定的種子都會保留，這時 `group` 和 `id` 不同。第二張起，如果 ComfyUI 沒有回應，就等到它連上再畫（`comfy_back`） |
| 動態島 | `board_ui/island.js`、`board_ui/island.css` | 最上面的小島和它的詳細頁。`isleView` 是純函式：吃 `/api/jobs` 與訓練的回覆，決定誰先、寫什麼、有哪些按鈕，由 `tests/island.test.cjs` 測試。`createIsland()` 只負責畫、找位置和開關。`board.js` 用 `look()`、`ended()`、`again()`、`series()` 告訴它有新的事。標了 `data-keep` 的元素，它不會蓋住。`data-keep="soft"` 的元素只有沒工作時的小標會避開 |
| 顯卡的小標 | `board_ui/island.js`、`board_ui/board.js`、`board_ui/island.css` | 沒有工作時，`isleView` 回傳 `rest`，小島變成安靜的小標。最上面一行的高度是 `--isle-room`，整頁從它下面開始，所以工作開始和結束都不會移動畫面。顯卡的數字在 `board.js`：`cardNumbers()` 是純函式，沒有回報的寫「未回報」、不畫長條。`showRuntime()` 把它寫進詳細頁的 `#isleCard`，再用 `look({card})` 告訴小島。一次讀不到不算數，上一次的答案用到 25 秒為止。詳細頁的 `layout()` 會量顯卡那一塊的高度，剩下的才給圖，所以正在跑的那一步一直看得到。詳細頁打開時每秒讀一次 `/api/gpu-status`，收起來時照舊 10 秒一次，分頁在背景時不讀。由流程 `card` 測試 |
| 一批圖的四格 | `board_ui/four.js`、`board_ui/four.css` | 一次畫好幾張時，單張畫面、圖片牆的大圖和動態島的詳細頁都用同一個 `noctqFour`。`fourOf()` 和 `fourFit()` 是純函式，由 `tests/ui-logic.test.cjs` 測試。`fourOf()` 決定哪幾張有格子：四張以內全部都有。超過時前三格固定，只有第四格跟著正在畫的那張換，所以其他格不會動。`fourFit()` 依圖的比例挑出最大的排法，不裁切。換排法要明顯比較大才會換，視窗稍微改變時才不會跳來跳去。格子只讀 640 像素的縮圖。正在畫的那格用同一個 `/api/preview/<id>?n=` 網址，所以不會多問伺服器。「還有 N 張」打開 `board.js` 原本的全部並排。圖片牆的格子由 `gather()` 和 `pick()` 打開。由流程 `four`（橫式）和 `four2`（直式、主頁、圖片牆、失敗、停止、改照片）測試 |
| 成品檢查 | `noctq_quality.py` | 只用 CPU，結果寫進 `result.checks`。提醒不會讓工作變成失敗 |
| 一次選好幾張 | `board_ui/choose.js` | 圖片牆的長按多選，和「同一組放在一起」的開關。圖片牆自己記選了哪些，圖庫沿用 `managing` 和 `selected`。`tilesOf()` 決定一格放一組還是一張，圖片牆、圖庫都從這裡拿。整組裡較早的圖由 `wholeFamily()` 補齊後一起選。 |
| 滑鼠和鍵盤 | `board_ui/desk.js` | 圖片兩側的箭頭、圖片牆的方向鍵和右鍵選單。選單的每一項都呼叫別處已有的按鈕或函式。`Ctrl`、`Shift` 點選在 `choose.js` |
| 同一組的圖 | `noctq_family.py`、`board_ui/group.js` | 每筆工作的 `family` 欄是組別，新增時就寫好，所以永久刪除其中一張也不會拆散。`GET /api/jobs` 的 `families` 是每組的張數，`GET /api/families/<組別>` 回傳整組。舊資料在啟動時補上，用自己加入的檔案改的舊圖由背景比對檔案。同時畫的幾張新圖算同一組，升級後第一次啟動會把以前的同批圖也合起來，這一步不會自動還原。環境變數 `NOCTQ_TOGETHER=0` 維持舊行為，只給升級測試用。一格裡的小圖來自 `/api/jobs` 的 `covers`（每組最新四張），版面是 `board.js` 的 `cutCover()` 和 `.mosaic`。`group.js` 是最近幾張的快速瀏覽，整組的視窗在 `board.js` 的 `openVersions()`，見下面的[一張圖改了什麼](#一張圖改了什麼) |
| 一張圖改了什麼 | `board_ui/change.js`（`noctqChange`）、`versions.js`（`noctqVersions`）、`versions.css` | 見下面的[一張圖改了什麼](#一張圖改了什麼) |
| 圖上的對照線 | `board_ui/curtain.js`（`noctqCurtain`）、`curtain.css` | 大圖、單張畫面和對照視窗共用。見下面的[圖上的對照線](#圖上的對照線) |
| 同一句話畫的幾張 | `noctq_brothers.py` | 一次畫幾張、「再來一張」和補畫，都是同一句話畫的，程式裡叫 brothers。每筆工作的 `batch` 欄是第一張的編號，`nth` 欄是排在第幾個，從 0 開始，`picked` 欄是選中的時間。這些是欄位，不放在 `options`，因為再來一張會複製 `options`。從其中一張改出來的是版本，`options.under` 記著它在哪一張底下：`batch`、`nth`，還有那一張的編號 `id`，所以那一張永久刪除了也還知道。只要還有版本，它的位置就不給別張。`under` 以資料庫裡的為準，正在畫的工作寫回 `options` 時不會蓋掉它（`still_under`）。一個位置只會看到一張圖：從垃圾桶或備份回來的圖，如果位置已經有別張，就排到下一個空位（`own_place`）。舊資料在啟動時補上，只補確定的，舊版一次畫的幾張新圖仍然各自一格。`GET /api/jobs` 的 `brothers` 是手上這幾組還缺的圖，例如很久以前畫的另外幾張。選一張用 `POST /api/jobs/<編號>/pick`。`/api/again` 帶 `instead: true` 時，新的一張站在失敗那張的位置，失敗的移到垃圾桶。工作台重新啟動後，要先向 ComfyUI 問清楚那張到底有沒有畫好，才會補畫 |
| 幫忙的圖 | `noctq_beside.py` | 一句話可以附上幾張別的圖，程式裡叫 helpers。`POST /api/jobs` 的 `helpers` 是清單，每一項是上傳的檔案（`upload`）或成品的編號（`job`），另外可以附上用途（`role`）、裡面是什麼（`what`）和框起來的範圍（`box`，四個 0 到 1 的數字）。有底圖時，第一張幫忙的圖是 pic2。沒有底圖時就是畫新圖，第一張是 pic1。`upload2` 是以前的寫法，當成只有一項的清單。用途是「畫風」而且文字沒有自己寫明時（沒有 `typed`），送出的指示會多一句「照它的畫風」。第三張起，節點的編號從 101 開始，前兩張的工作流一個位元組都沒變，`test_graphs.py` 會比對。ComfyUI 一次能讀幾張，由 `picture_room()` 從 `/object_info` 查，網頁用 `GET /api/picture-room` 問，答案包含底圖。放不下時會說明要拿掉幾張，不會自己少用一張 |
| 還在畫就先寫下一句 | `noctq_after.py` | `previous` 可以是還沒畫好的圖。這件工作排進隊伍，`options.needs` 記著它在等哪一張。那一張一畫好，它就拿到自己的一份，之後和別的工作一樣。那一張失敗時，它留在隊伍裡，`line` 的那一項有 `stuck` 和 `ways`，後面的工作先畫。`again` 是補畫前一張：`/api/again` 帶 `instead: true`。`before` 是改用再前一張：`POST /api/jobs/<編號>/skip`。它等的那張被永久刪除時，`options.before` 會記著再前一張（`keep_ways`）。兩個都沒有時，`ways` 是空的，只能把它拿掉 |
| 當掉後接著畫 | `noctq_underway.py` | 正在畫的那張和它的批次記在 `underway` 表，當掉後用來接回。`sent` 表示已經交給模型或 ComfyUI，`tries` 是重來過幾次。舊版不認得這張表，也不會動它。`GET /api/jobs` 的標頭 `X-NoctQ-Trash` 說網頁已經有哪一份垃圾桶的前 100 列，相同時回答就不含 `trash`，沒有送的網頁照舊拿到全部 |
| 手機和電腦共用的草稿與對話 | `noctq_shared.py`、`board_ui/shared.js`、`draft.js`、`talk.js` | `shared` 表的一列是一句草稿、一題對話、一段對話的刪除記號，或這張表的名字。圖放在資料夾 `data/shared`，檔名是 SHA-256。每次寫入都帶 `was`（看到的版本）和 `n`（這一頁送出的第幾次）。中間有人先寫過，兩句就都留著，規則在 `take()` 和 `goes()`。放在旁邊的那一句用頁面取的名字（`aside`），同一頁的兩句才不會互相蓋掉。`seen` 是頁面看過的每一頁的 `n`，換回較舊的歷史時，靠它認出誰比較新。`POST /api/jobs` 的 `draft` 讓圖片工作和草稿的結束在同一筆交易裡。頁面用標頭 `X-NoctQ-Shared` 說出它知道的號碼，號碼一變，`/api/jobs` 的等待就立刻以空的 304 結束。舊版不認識這張表，也不會動它。`tests/test_shared.py` 的 `Page` 是頁面該怎麼做的樣本，`ROUNDS=20000` 可以多玩幾局。頁面這一邊，`shared.js` 負責收送、每個分頁自己的紀錄和「沒送出的」清單，最上面的純函式由 `tests/shared.test.cjs` 測試。`draft.js` 是圖片輸入框怎麼讀出來、怎麼換成另一句。只在看的頁面絕不寫入，剛碰過的輸入框 3 秒內不動。瀏覽器裡的 IndexedDB 都留在版本 1，舊版才打得開。兩台裝置的流程是 `both`、`apart` 和 `chat` |
| 自己的資料夾 | `noctq_folders.py`、`board_ui/folders.js`、`folders.css` | `folders` 表是資料夾，每筆工作的 `folder` 欄是它在哪一個，空的就是成品。檔案不搬動。`GET /api/jobs` 的第一頁只有成品，另外回傳 `folders`、`spread`（分在幾個地方的組）和 `placed`（移動過幾次）。網頁用 `X-NoctQ-Folders` 要打開的資料夾，用 `X-NoctQ-Also` 要可能在資料夾裡的底圖。`placed` 變了，網頁就問 `/api/folders/where`：手上的圖現在在哪裡，已載入的清單又缺了哪些圖。一次最多補 500 張，其餘按「載入更早的記錄」會接著載。問題沒有送到時，3 秒後再問一次。刪除的資料夾先標記，下次啟動才清掉，所以可以復原 |
| 讀不到的訓練圖 | `board_ui/again.js` | 訓練頁的圖沒有讀到時（工作台重啟、手機斷線），網址不會變，所以自己隔 1、2、4… 最多 15 秒再讀一次。讀到之前是灰色的。由流程 `trained` 測試 |
| 從電腦選資料夾 | `noctq_pick.py`、`board_ui/pick.js`、`pick.css` | 訓練頁用它走過電腦的資料夾，備份用它選位置（這時只給資料夾，不列圖片，見檔案開頭）。只讀和複製，不寫入那些資料夾。路徑一律放在 POST 的內容裡，不放網址。`POST /api/pick/folder` 列出一層，帶 `deep` 時連下面每一層的圖，頁面不等了就停。`/count` 數看得到的那幾個資料夾，`/preview` 給一張小圖。`POST /api/training/<名稱>/copy` 一次複製一張，檢查用上傳的 `add()`，所以 `board.js` 的 `add()` 不分圖從哪裡來。讀磁碟用自己的執行緒，連不上的網路磁碟才不會卡住整個工作台。路徑前面加 `\\?\`，超過 260 個字也讀得到。常用資料夾和磁碟由 `noctq_places.py` 找。由 `tests/test_pick.py` 和流程 `pick` 測試 |
| 每個視窗都有的動作 | `board_ui/windows.js` | 點視窗外面就關，手機往下拉也關。先捲動、再關閉：標題那一條隨時能拉，會捲動的內容要停在最上面一下，再慢慢長拉才算。兩者都呼叫 `close()`，所以視窗要留到下次的內容，寫在它自己的 `close` 事件裡。 |
| 接著改 | `board_ui/chain.js`、`board.js` 的 `followBase()` | `noctqChain.grew(j)` 判斷一張圖是不是從輸入框裡的底圖長出來的，自己的檔案也算。只有這種圖會在寫到一半時接手當底圖，也只有它會放掉用過的選區。上次的選區、「從原圖改」和借來的種子也在這裡。頁面流程是 `chain` |
| 排隊中的改動也累加 | `noctq_onward.py`、`noctq_board.py` 的 `build_on()` | 網頁送出 `after`，值是還沒畫好的那筆工作。輪到時由 `source()` 往前找第一張有成品的圖，`begin_with()` 用它換掉送出時的底圖，並接手畫風和組別。換不了時照用原本的底圖，並寫進 `notes`。一組圖的第二張起有 `series`，所以「接在一組後面」是接最新的那張。測試是 `tests/test_onward.py` |
| 等別的程式讓出顯存 | `noctq_gpu.py` 的 `NoRoom`、`image_slot()` | 只有排隊中的圖會等，每 0.5 秒看一次，等的時候不占租約。其他工作仍然直接結束並說明原因 |
| 每張圖自己的句子 | `board_ui/apart.js`、`board.js` 的 `turnToThis()` | 輸入框裡一次只有一句。換到別張圖寫字時，原本那句連同照片、第二張圖和選區放進 `noctqApart`，回去時再拿出來。字存在 `localStorage` 的 `noctq-apart`。在工作台上，放進去的那句仍是一列草稿（`row`），所以另一台也看得到。那一列在別處改過、送出或清掉時，這裡就放掉它。頁面流程是 `ownwords` |
| 跟著一句話來的「不要出現」 | `board_ui/howto.js` 的 `withGuests()`、`board.js` 的 `guests`、`noctq_board.py` 的 `came_along()` | 他自己的清單是 `wantedNegative`（畫新圖）和 `wantedAvoid`（改圖）。從對話帶進來的字不放進這兩個清單，而是放在 `guests`，和 `written` 一樣跟著那一句走：換底圖、存草稿、復原都帶著它，送出或清空時就沒有了。要讀整份清單時用 `negativeNow()` 和 `avoidNow()`。`as` 是他在欄位裡留下的整串，所以他拿掉的字不會回來。`less` 是他自己寫的、這一句先不用的字，只有診斷會用到。送出時整串在 `negative`，帶進來的那幾個另外記在 `negative_guests`，所以再畫一次和帶回設定分得出來。頁面流程是 `once` 和 `proposed` |
| 怎麼畫：一行字與六列 | `board_ui/howto.js`（`noctqHow`）、`how.css` | 六列的排法只寫在 `how.css`：形狀和張數各五格，其他四列是點開的一行。直的視窗把名稱放在格子上面，電腦和橫放的手機放在左邊。點開後的內容在 `simple.css` 和 `wall.css`，整塊放在頁面哪裡在 `home.css`。一行尾端的字用 `sayRow()` 寫，照平常的會變淡。控制項仍是 `board.js` 的那些，`howto.js` 只負責那一行字、按鈕和名稱。`nameSettings()` 每次都呼叫 `noctqHow.draw()`。新增設定時，把名稱和舊名字加進 `PLACES`，「找設定」才找得到。只用一次的設定在送出時由 `spent()` 放掉。頁面流程是 `homes` |
| 句子裡的設定，和會補上的字 | `board_ui/plan.js`（`noctqPlan`）、`noctq_ahead.py` | `read()` 不碰頁面，整段都是設定的字才算，測試是 `tests/plan.test.cjs`，一半是陷阱句。讀到的值蓋在設定上面：`aspectNow()`、`backdropNow()`、`artUse()`、`countNow()` 會先問 `noctqPlan.now()`，所以請用這幾個，不要直接讀控制項。`words()` 把那些字從送給模型的句子拿掉，張數除外。`/api/write-ahead` 會回傳寫好的 `text`，加上 `live: true` 就改成一行一個 JSON，邊寫邊送。畫面由 `paper.js` 負責。頁面流程是 `says` |
| 邊寫邊看的補寫 | `noctq_live.py`、`noctq_writing.py`、`noctq_helper.py`、`noctq_basalt.py`、`noctq_ollama.py` | 一次補寫有一個 `Live`，放在 `hears` 這個 `ContextVar` 裡。寫字的執行緒告訴它狀態和每一小段，所以沒有人在聽時，問模型的方式完全一樣。聽的人出錯只記錯誤的種類，不影響補寫。`POST /api/writing` 立刻回答，工作在背後做，同一個 `id` 再送一次還是同一次補寫。`GET /api/writing/{id}` 是一行一個 JSON：`whole` 是到目前為止的全文，`add` 接在後面，`sure` 是已經確定的字數，最後一行是結果。`job:<工作的 id>` 可以聽正在畫的那張，它在等一次補寫時，也會聽到那一次的字。`POST …/stop` 停止，已經寫完的整句會留下來。停止比補寫先到時，工作台會記住那個 `id`，之後到的補寫不會開始。工作帶的 `writing` 還沒到時，最多等 8 秒。`round` 是第幾輪，`why` 是原因，`like` 是前一次和同批的另一張太像，`ran` 是已經過了幾秒。補寫和對話一樣在 `LEASE` 排隊，沒有期限，時限從拿到顯示卡才開始算。ComfyUI 裡的模型一次給全文，所以只有狀態，沒有逐字。測試是 `tests/test_writing.py` |
| 補寫後先校對 | `noctq_proof.py`、`noctq_helper.py` 的 `structured()`、`noctq_board.py` 的 `proofed()` | 要求帶 `proof: true` 時才做，沒帶就和以前一樣。只有新圖、Basalt 模型剛寫好的字才校對，條件在 `suits()` 和 `fits()`。改圖、參考圖、去背、無縫圖樣、照意見改寫、再補一段和手寫的字都不做。同一批的字太像時先重寫，留下來的那一份才校對一次。`corrected()` 是一般的程式：引用的句子要剛好出現一次，你寫的字和你要寫在圖上的字不改，補寫的清理規則只用在換上的那一小段。沒有用的修正和原因放進過程紀錄的 `unused`。回答讀不懂時再問一次，其他失敗都維持原本的字。`structured()` 取回答裡最後一個有指定欄位的 JSON。指示 `PROOF` 和 `PROBLEMS` 量過才定案，改字要重新量。有「不要出現」時，後面接補寫用的 `AVOIDED`，這個組合還沒有量過。要寫在圖上的字由 `_wanted()` 找。在網頁上補寫時，校對的時限從它自己開始時算，超過就留下原本的字。測試是 `tests/test_proof.py` |
| 補寫的每一版 | `noctq_writing.py`、`shared` 表的 `words` | `key` 是一張紙（`sheet`），`place` 是第幾版。已經有的字不修改，也沒有數量上限。某一張在 `texts` 裡是 `null`，輪到時才寫好，就由 `filled` 補進那個空位。空位已經有別的字，或這次的「不要出現」不一樣時，會另外加一版。那一版的 `avoid` 是新的，`older` 記住沿用的那幾張當時聽到的是什麼，`apart` 留著它們的短名稱，`from` 是上一版。要問某一份字的補寫聽到什麼，用 `told_of`，網頁是 `toldOf()`，不要直接讀 `avoid`。每張圖的 `version` 一定指向有它那份字的版本。改寫或停止時，沒有寫到的那幾張保留原來的字，`older` 也照樣記住它們。工作台先存好，再告訴網頁。`how` 是 `first`、`other`、`hint`、`more`、`hand`、`half` 或 `auto`。`GET /api/words/{sheet}` 讀全部，`POST` 加一版，帶 `id`，所以送兩次還是一版。沒有圖也沒有草稿提到一張紙時，`{"gone": true}` 或垃圾桶的永久刪除會刪掉它的字。送出的工作帶 `texts`（每張一段，`null` 就輪到時才寫），也能帶 `writing: id` 等那一次寫完。那一次沒寫成時，`unwritten` 會寫原因和改用哪一份字。`alike` 記住重寫過仍然很像的是哪幾張，從 0 開始，後面是重寫的次數，畫圖時會變成 `same_note`。網頁的草稿把一次補寫的句子、「不要出現」和要不要換過去存在 `going`，所以重新載入後不會算到別的句子上 |
| 送出前看「實際送出的字」 | `noctq_writing.py` 的 `/api/sent`、`noctq_reference.py`、`noctq_wide.py` | 組出全文的函式沒有副作用，畫圖和 `/api/sent` 用同一個，所以兩邊一字不差。`nth` 是要看第幾張，從 0 開始。新增會加進提示詞的東西時，請加在那裡 |
| 每張各有一份字 | `noctq_each.py`、`noctq_board.py` 的 `put_details()`、`plan.js` 的 `request()` 和 `wishes()` | 卡片裡的字從 `paper.js` 的 `his()` 算出哪些是他自己的：原句，加上他手改的那一段。`take().own` 就是這一份，這次要寫字的那幾張從它寫起。一組只有一份要求，所以那幾張裡有一張在他手改別張時已經有字，`his()` 就不算那次手改。他看過的字放在 `texts`，`null` 的那幾張輪到時才寫。沒有 `sheet` 的舊草稿照舊：`written.from` 是原句，`written.wish` 是算他自己的字。新寫的字會和同一批的其他張比：扣掉原句和畫風之後，相同的詞對達到 0.45 就換種子和方向重寫，最多 2 次。界線是用 85 份真實補寫量的，數字寫在檔頭。測試是 `tests/test_each.py`，替身寫的字要用 `tests/scenes.py` 的 `<scene>`，只差一個數字會被當成同一份 |
| 句子下面的補寫 | `board_ui/paper.js`（`noctqPaper`）、`paper.css` | 「會送出什麼」只由 `picked()` 和 `take()` 決定，不要另外讀 `written`。`written` 有 `sheet` 時，`at` 是看著的版本，0 是只用原句，`hand` 是正在改、還沒變成一版的字。沒有 `sheet` 的 `written` 是放進輸入框的字，照舊。改圖時只有「不要出現」不同的話，`goes()` 留下手改過的字，其他給 `null`，輪到時重寫。哪幾份是手改的由 `byHand()` 沿著 `from` 找。模型重新寫的字就算開頭和他的一樣，也不算他的，只有接著他的字寫的才算。目前的底圖是哪一張成品，只問 `baseNow()`：帶回設定時底圖是檔案，`slots[0].of` 記著它是哪一張，重新載入也還在。之後送出的只有檔案，所以工作把那個 `id` 記在 `copy_of`。頁面流程是 `paperbase`。`unheard()` 說新的「不要出現」是不是沒有人讀到，卡片和句子下面那一行都用它。頁面流程是 `paperstays`。每一版寫好或被選到時，`written.made` 記下 `toldNow()`，就是補寫模型除了句子以外聽到的設定。`stale()` 說它和現在是否不同，`renews()` 讓沒有字可送的過期卡片在送出時重寫。寫作模型和思考強度不算。頁面流程是 `paperstale`、`papercoming`、`paperseen` 和 `paperquick`。卡片有 `line`、`some`、`all` 三種大小，寫在 `#desktop` 的 `data-paper`。版本存在 `localStorage` 的 `noctq.words.*`，斷線也能翻。測試是 `tests/paper.test.cjs`，頁面流程是 `paperstates`、`paperbeside`、`paperversions`、`papersets`、`paperplace` 和 `paperaway`，內容在 `tests/page/paper.mjs`。名稱以 `paper` 開頭的流程會多開一個逐字寫的 Basalt 替身，速度由 `pace` 決定 |
| 畫風的空格 | `noctq_gaps.py`、`noctq_board.py` 的 `process()` | 網頁送出 `style_gaps`，輪到那張圖時才補。模型問不到時，空格連同前面的逗號一起拿掉。模型有回答但沒有字時，工作會停下來並寫出空格的名稱。一組圖每張各補一次。測試是 `tests/test_gaps.py` |
| 畫風的公版 | `noctq_style_form.py`、`board_ui/form.js`（`noctqForm`） | `POST /api/style-form` 收 `text`、`lora`、`trained`（LoRA 訓練時的那一句）和 `pictures`，回答 `text`、`apart`（像是畫面內容的字）、`open`（沒提到的項目）、`missing`、`added`、`lost`（不見的字）、`fresh`（多出來的字）和 `same`。它只排字，不存檔。空格、`pic1`、引號裡的字、否定（`denied()`）和數字（`counts()`）由程式比對，少了就再問一次，還是少就寫在 `missing`。`apart` 裡有使用者沒寫過的字時，那一段不送給頁面。網頁不等了，伺服器就停下來並讓出顯示卡。`form.sync()` 掛在 `rebuild()` 裡。每一份文字（共用的，或某個 LoRA 自己的）各有自己的幾個版本。手改過的新版再編排時留成「上一版」。關視窗時由 `form.keep()` 放進草稿，換畫風或存檔後才清掉。測試是 `tests/test_style_form.py`，頁面流程是 `styleform` |
| 每樣東西的選單 | `board_ui/menu.js` | 右鍵、長按、`Shift`＋`F10` 和三個點打開的是同一個 `noctqMenu`。東西是一個節點時用 `of(node, make)`，`make()` 給 `{label, groups}`；圖片用 `seek()` 找。危險的一列自己一組，放最後。第五個值是第一次按時先問的話。`/video` 也用它，所以裡面沒有 `board.js` 的名稱。改名的小視窗 `#nameDialog` 由 `name()` 打開。手指操作時，超過 8 列就改成下方的圖示頁（`shape()` 加上 `.as-sheet`），視窗太矮放不下清單時也一樣。內容仍是同一份。`beside: true` 讓清單站在按鈕左邊，`press(button, made)` 給自己處理點擊的按鈕用。一列也可以是 `{says, of: [[名稱, 做什麼]], can}`，會排成一排短選項，例如「延伸到」。圖片的選單只有一份，在 `desk.js` 的 `entries()`；大圖的「⋯」是 `noctqDesk.large(想找的那一列)`，圖示在 `noctqLarge.SIGNS`。頁面流程是 `onemenu`、`menusheet` 和 `listmenu` |
| 主頁上的影片 | `board_ui/films.js` | `noctqFilms` 只在有 `data-video` 時讀 `/api/videos`：有影片在做時每 1.5 秒，平常每 15 秒，頁面看不見時不讀。它把影片交給 `queue.join()`，動態島問 `going()` 和 `ended()`。租約裡影片也叫 `image`，`named()` 和 `waits()` 只在頁面上改寫成「做影片」。測試是 `films` 流程和 `tests/island.test.cjs` |
| 貼上或拖進來的圖 | `board_ui/drops.js` | 主頁的貼上，和拖檔案時蓋住整頁的兩塊區域。看著成品或改圖時先當參考圖，幫的是畫面上那一張（`studio.changes()`），其他時候是要改的圖。被換掉的底圖、選區和句子由 `snapshotDraft()` 記住，按「復原」就回來。對話和視窗自己收自己的圖 |
| 圖片拿來做什麼 | `board_ui/take.js`（`noctqTake`） | 只是把原本的四個入口排成一題。「學畫風」會記住那張圖，顯示卡一空就呼叫 `describe(0)`，讀完由 `took()` 採用，不開分析視窗 |
| 再畫一次與比較 | `noctq_redraw.py` 的 `front()`、`noctq_board.py` 的 `weigh()`、`further()`，`board_ui/repair.js` | 自己開始的補畫帶 `round`（沒照做的從 1 算起，壞的新圖是 0，改圖換做法是第幾種），結果先寫 `behind`，核對完才知道誰在前面。網頁等 `behind` 變成 false 才換過去，圖片牆和底圖也不選 `behind` 的圖。`redraw` 是 `true`、2 或 `"all"`，`mend` 是壞圖重畫。漏畫的補畫停止時不留紀錄。壞圖重畫是排在隊伍裡的一般工作，停止時照一般工作留下紀錄。圖片下面那一行由 `noctqRepair.draw()` 排：最要緊的在前面，其餘收起來 |
| 改了卻沒變時的做法 | `noctq_ladder.py`、`noctq_board.py` 的 `further()`、`noctq_quality.py` 的 `nothing_done()` | `WAYS` 是依序嘗試的清單，調順序或加做法只改這裡。每種做法改的是原工作選項的複本，回傳頁面要寫的名稱。這次沒有作用的做法回傳 `None`，所以一定會結束。畫失敗的嘗試由 `process()` 交給 `further()`，照樣換下一種。停止若在下一種做法排進隊伍的途中按下，`further()` 排完後自己拿掉。批次剛結束時，`take_place()` 把 `last_batch` 裡的原圖換成改到的那張。工作的 `ladder` 欄記著 `from`（照哪一張的選項畫）、`root`、`set`（同一次送出的）、`used`、`way`、`name`。全部用過時，結果寫 `spent`。`guidance` 由 `noctq_reference.graph_of()` 畫。原本的第四種「前幾步只看字」用真模型量過後拿掉：畫出來和原圖完全不像，卻會算成有改動。重啟前已經排隊的那一次，照一般改圖換種子畫。測試是 `tests/test_board_flow.py`、`tests/test_quality.py` 和 `fix` 流程 |
| 誤差曲線的大圖 | `board_ui/curve.js`（`noctqCurve.open(run, steps)`） | 訓練頁與控制島共用。打開時自己讀 `/api/training-progress`，關掉就停。只放大步數，誤差的刻度跟著看得到的部分走。練完的曲線由 `keep_curve()` 存在該次的訓練設定檔（`誤差`），`detail()` 的 `curve` 送給頁面，這時不讀 `/api/training-progress`。 |
| 訓練問模型的過程 | `noctq_asked.py`、`tools/train_style.py`、`board_ui/asked.js`、`asked.css`（`noctqAsked.open(name, file, pictureOf)`） | 寫描述時的每一題都記在資料夾的 `training-asked/<開始時間>`：每張圖一個只增加的 `.jsonl`，正在回答的那一題在 `.now`，規則每次執行只存一份。步驟的名稱放在 `noctq_asked.stage` 這個 context variable，用 `during()` 或 `stage.set()` 在每一步開始的地方設定。新的一步要自己加名稱，否則會算進前一步。等待由 `at_work` 告知，回覆由 `listens` 一小段一小段送來，最多每半秒抄一次。Ollama 要算把握的題目不能分段送，所以寫完才看得到。記錄出錯時只寫一行日誌，不含內容，也不會影響訓練。`repeated()` 用算術找重複的句子，只做記號。只留最近 3 次，刪除訓練時由 `forget()` 一起刪。它不在訓練的資料夾裡，也不在備份裡，`GET /api/training-progress` 也不會提到它，`tests/test_asked.py` 會證明這些。頁面用 `GET /api/training/{name}/asked` 拿清單，用 `/asked/{file}?from=N&run=ID` 拿一張圖第 N 題之後的部分，`*` 是整個資料夾的清單。頁面打開時每秒問一次，看不到時不問。測試是 `tests/asked.test.cjs` 和 `asked` 流程 |
| 怎麼畫出來的 | `noctq_record.py`、`noctq_why.py`、`board_ui/record.js`、`read.js` | 見下面的[過程紀錄](#過程紀錄) |
| 圖片的文字 | `board_ui/words.js` | 「你寫的」「補寫後的」和之前幾步的複製與放進輸入框。輸入框有字時，用 `noctqDesk.menu()` 問要換掉還是接在後面。`noctqWords.of(job)` 給出每一段和它的記號：補寫過的字帶 `{text}`，送出時就不再補寫。 |
| 當掉後重啟 | `noctq_supervise.py` | 只在 Windows 回報原生當機時重啟 ComfyUI。正常結束不會重啟 |
| 在 ComfyUI 打開執行中的工作 | `noctq_canvas.py`、`comfy_nodes/` | 送出時附上畫布格式的工作流。ComfyUI 0.49.0 只回傳已完成工作的工作流，所以啟動時多載入一個小模組，補上排隊中與執行中的工作。它不新增節點 |
| 一起啟動的指令 | `noctq_start_with.py`、`Start-NoctQ.ps1` | `start_with` 的每一句都由 PowerShell 執行。`Start-NoctQ.ps1` 只負責叫起這個程式，不等它。輸出先經過管線才寫進記錄，因為指令啟動的服務會一直握著拿到的檔案。`-With` 和 `-Without` 由 `noctq_setup.with_key()` 只改 JSON 裡的那一段文字 |
| 重送中斷的工作 | `noctq_comfy.py` | ComfyUI 重啟後找不到原工作時，自動重送一次 |
| 重啟後接回 | `noctq_board.py` | 工作台重啟時，向 ComfyUI 查詢未完成的工作並接回成品 |
| 每日備份 | `noctq_autobackup.py`、`noctq_daily.py` | 前者管設定和時間，後者是另外一個低優先權的程序，做備份和還原。它從標準輸入拿到一件工作，輸入關閉就停下。`noctq_places.py` 找雲端硬碟。備份不佔住 `Maintenance`。做完後照設定的 `old` 清掉舊檔案：`same` 只清重複的，`newest` 只留最新的，`all` 不清。只剩備份裡有的，每一種都留著。接著 `read_again()` 重讀一部分舊檔案，結果記在 `checked.json`。它只提醒，不改也不刪。`damaged()` 列出的檔案 `Broom` 不刪，也不當成完整的一份 |
| 更新前的歷史紀錄 | `noctq_before.py` | `boot()` 在改資料庫之前呼叫 `keep()`。程式檔的 SHA-256 和上次啟動時不同，就複製一份到資料夾 `backup/before-update`，留 3 份。存不成時照常啟動，原因在 `logs`，也由 `GET /api/backup` 的 `before` 交給網頁 |
| 查看和刪除備份 | `backup.js`、`noctq_autobackup.py`、`noctq_daily.py` | 展開時才向 `GET /api/backup/files` 要各資料夾的大小和檔數，捲動時分批讀取。`POST /api/backup/delete` 先對照每次備份的清單、加密目錄的位置和本機紀錄。使用者確認後重算一次，相符才刪除。刪日期只移除該次清單和其他日期用不到的檔案。刪檔案不改舊清單，還原會指出並跳過少掉的檔案。送 `all` 是刪掉全部認得的檔案，再加 `again` 就由工作台接著重新備份。刪除與備份、還原共用同一把鎖。 |
| 私人的備份 | `noctq_private.py`、`noctq_secret.py` | 前者決定哪些畫風、訓練和 LoRA 是私人的，不確定時都算。每個檔案在得到正式名稱之前，都會重讀一次設定。還原時先記下私人的名稱，才把內容放回去。有密碼時，每一種都加密，標記只決定沒有密碼時什麼不放過去。歷史紀錄、參考圖和畫好的圖不看標記，沒有密碼就不放過去。圖片合成約 64 MB 一包，每次只包新的。每次備份另有一份加密的目錄 `index.json`，寫著哪一包有哪些檔名，還原和換電腦時都靠它。`noctq_secret.py` 保存密碼，並用 Windows 的 CNG 寫出 WinZip AES-256 的 `.zip`。格式規定用 SHA-1 和 1000 回合，改了別的程式就打不開 |
| 游標與手機鍵盤 | `board_ui/board.js` 的 `caret()` | 網頁要把游標放進文字欄位時都用它，不直接呼叫 `focus()`。手機上它不會叫出鍵盤，除非有人正在打字。頁面流程 `keyboard` 檢查每個入口 |
| 從手機連線 | `noctq_phone.py`、`board_ui/phone.js` | 工作台只聽 `127.0.0.1`，由 `tailscale serve` 把一個 HTTPS 網址轉過來。`phone.origin(req)` 是唯一決定哪個 Host 和 Origin 算數的地方，`guard()`、遮罩和回放封裝都問它。`settle()` 讓 Tailscale 符合開關的狀態，每次都重看一次，所以在別的地方登入或同意之後會自己接著做。只用沒人占用的埠，關掉時只拿掉自己加的那條。測試用 `tests/fake_tailscale.py`，不會執行真的程式。它的輸出照著 Tailscale 1.106 的原始碼寫，新版改了格式就要跟著改 |
| GPU 租約 | `noctq_lease.py` | 用檔案鎖協調共用顯示卡的環境，先到先用。程序結束時，系統會自動解除鎖定。`Together` 讓同一個程序對同一個模型的幾題共用一次租約：有人在排隊、有一題出錯，或要換模型時，就不再讓新的一題加入，等手上的都答完才放手 |
| 自訂畫風 | `noctq_looks.py`、`noctq_backup.py` | 每個畫風是 `styles` 裡的一個資料夾，內容和匯出檔相同。存檔時最後才換 `畫風.json`，換好才算數。每次讀取都附一個版本，拿舊版來存會被拒絕。舊的瀏覽器資料由 `board.js` 的 `moveLooks` 搬進來 |
| 顯示卡上的模型名稱 | `noctq_names.py` | 持有租約的一方用 `uses=` 把簡短名稱寫進 `holder.json` 的 `model` 與 `use`。工作途中換模型時用 `LEASE.using()`。舊版沒有這兩欄，網頁會寫「那邊沒有寫是哪個模型，不影響畫圖」 |

- 修改尺寸或步數時，只改 `noctq_sizes.py`，不要在網頁另外寫死。
- `localfast` 是局部改色專用的設定，不在畫質選單裡。
- 批次中的圖片之間會保留模型。`keep_warm_seconds` 決定最後一張完成後保留多久，預設是 0。
- Basalt 的模型可以有自己的設定：`"basalt_models": {"檔案": {"name": "顯示的名字", "options": {"spec": 0}}}`。只寫名字的舊格式照樣能用。
  - `options` 寫進引擎設定檔裡這個模型的那一項，所以比 `engine` 優先。換模型時引擎不用重新啟動。寫錯的設定只會讓這個模型載不進去。
  - 要知道某個模型實際的值，用 `noctq_basalt.option(model, key)`，不要直接讀 `basalt_options`。
  - 有些模型一定會先思考，例如 Muse Glimmer。它的 `reasoning-wrap-up` 設成 `bare` 時，沒有選思考強度的題目會帶 `reasoning_budget_tokens: 1`，它想一個 token 就開始回答。引擎不會替它列出 `none`，所以 `learn()` 會補上，網頁才有「不思考」可以選。短的題目另外加 `CLOSING` 個 token，結束思考的標記才不會用掉回答的長度。
  - 選了思考強度時只送 `reasoning_effort`。引擎的 `answer-room` 會留下回答的長度。
- `keep_model_seconds` 決定寫完或檢查完訓練圖的描述後，大模型再留多久，預設是 300 秒，0 是不留。寫描述的程序會照常結束，由工作台接手保留，見 `noctq_training.adopt()`。引擎自己卸載的時間（`noctq_ollama.KEPT` 和 `noctq_basalt.LEFT`）一定要比它長。
- 測試環境的範例把 `gpu_lease_dir` 設成自己的資料夾，因為它只用 CPU。測試環境要使用 GPU 時，請改成和日常環境相同的資料夾。

## 步驟和模型

開始前的計畫、正在畫的進度、畫完的紀錄，用的是同一組步驟代號（`noctq_steps.KEYS`）。名稱和圖示只寫在 `steps.js` 的 `STEPS`。

| 部分 | 做什麼 |
| --- | --- |
| `foretell()` | 從顯示卡現在的狀態，一步一步推算哪裡要載入模型。只計算，不碰顯示卡，也不問引擎 |
| `Loaded` | 記下 ComfyUI 有哪些模型檔。每一張送出的圖（graph）都經過 `through()`，所以改了 graph 不用改這裡 |
| `Card` | 計畫用的顯示卡：保留哪一種工作的模型、有哪些檔案、哪一個大模型 |
| `Times` | 每一步平常幾秒，取最近五次的中位數。啟動時從歷史讀最近 200 張。沒有紀錄時用 `SECONDS`。每個大模型有自己的載入時間，因為大小差很多 |
| `Way` | 一筆工作實際做了什麼。每次載入自成一步。執行中在工作的 `way`，畫完存在 `result.way` |

- `POST /api/steps` 回傳一張新圖的步驟。傳 `uses` 時，回傳每件事用哪個模型和多花幾秒。
- 列的欄位：`key` 是步驟，`id` 是模型，`usual` 是平常幾秒。載入另外有 `what`（檔案的代號，見 `letter()`）、`leaves`（誰要離開）和 `how`（`back` 是載回來）。`later` 是圖畫好後才做的。`sure: false` 是不能確定。`bad` 是那一步沒有成功，但工作繼續做，例如 Ollama 沒有那個模型。這種載入不算換模型，也不拿來估時間。
- 正在畫的時候，下一張圖之前可能還有對話或別的工作台，見 `noctq_board.comes_between()`。它們用過後顯示卡是空的。
- 沒有人會通知網頁 ComfyUI 重新啟動過，或有人在它自己的頁面畫圖。所以保留模型時，回覆裡有 `until`，網頁過那麼多秒會再問一次。
- ComfyUI 預設只留下這張 graph 提到的模型。`KEEPS_LAST` 打開時，補寫和看圖的 graph 也提到上一張圖的載入節點，但不接到任何地方：在的會留著，不在的不會載入。見 `noctq_comfy.beside()`。`Loaded.through()` 和 `Card.before()` 照同一條規則算。
- 要不要這樣做，只看 `noctq_comfy.KEEPS_LAST`。它還沒有在真的顯示卡上量過，所以現在是關的：graph 和原來一樣，計畫也照原來的規則算。想比較一次時，用環境變數 `NOCTQ_KEEPS_LAST=1` 啟動。測試也只在需要的那一個測試裡打開。
- `comfy_args` 有 `--cache-ram` 而且記憶體夠時，沒有提到的模型也會留著，見 `keeps()`。
- 大模型寫字時，會連排隊中的工作一起寫，改圖和每張各寫一份的批次也算。哪些可以先寫由 `early()` 決定，工作台的 `write_waiting()` 和計畫的 `in_line()` 都用它。
- 一次最多寫 `AT_ONCE` 份。同一批沒有時間上限，因為再載入一次大模型比多寫幾份久。別的工作超過 `WITHIN` 秒就不再開始寫。
- 還沒輪到的那幾張，字放在 `batch.words`（正在畫的那一批）或 `options.line.words`（還在排隊的批次）。`read.js` 從這兩個地方顯示。
- 網頁上的秒數只有一個來源。「怎麼畫」最下面那一行、整批的時間和「畫質」的提示，都用 `/api/steps` 的計畫。正在畫的倒數（動態島）用同一張清單，見 `taskSteps.remains()`。補寫那一頁會蓋住那一行，所以它自己寫大約多幾秒。
- 新增一種步驟時，改 `KEYS`、`STEPS` 和那件事的函式（例如 `picture()`、`words()`）。會載入模型的程式碼用 `noctq_steps.told.get()(…)` 說出它正在做什麼，沒有成功時說 `'failed'`。
- `tests/test_steps.py` 在每次送出前先問 `/api/steps`，再比對假的 ComfyUI、Ollama、Basalt 真的載入了什麼。改了保留或卸載的規則，這個測試要一起過。
- 別的地方要畫同一張清單，呼叫 `taskSteps.show(節點, 工作)`。它自己會更新，並回傳每一列。`taskSteps.present(列)` 給只放得下一步的地方，`taskSteps.remains(列)` 是還要幾秒，不知道時是 `null`。
- 樣式不能寫在 HTML 裡，所以長度放在 `data-v`，由 `dress()` 套上。用 `listHTML()` 自己組畫面時，要經過 `put()`。

## 過程紀錄

一張圖從打字到畫好的每一步，記在資料夾的 `how-drawn.sqlite3`，由 `noctq_record.py` 寫入，和歷史分開。

| 部分 | 做法 |
| --- | --- |
| 在哪裡記 | 三個每段字都會經過的地方：`noctq_helper.ask()` 和 `ask_during_job()`（每次問模型）、`noctq_comfy.execute()`（送給 ComfyUI 的整張圖，用 `noctq_why.told()` 讀出）、`noctq_board.details_for()`（哪幾次問答合成一段字） |
| 屬於哪張圖 | 兩個 context variable：正在做哪一張、正在寫哪一段。都沒設定時什麼都不記，所以訓練、影片和翻譯不受影響 |
| 先寫好的字 | 寫好的字先留在記憶體，最多 400 段，用「寫好的字加上原句」的 SHA-256 當鑰匙。工作開始時用送來的字找回那一段，照意見改寫過的也會找回更早那一次。沒送出的不會寫進檔案 |
| 替排隊的圖先寫的字 | 用 `hold()` 寫進檔案，工作編號前面加 `HELD` 記號，重開之後還在。整批的字用 `hand_over()` 跟著下一張走，工作離開隊伍時用 `let_go()` 放掉 |
| 問題的內容 | `q.really()` 在最後送出的地方更新指示和思考程度，所以記下的和模型收到的一樣 |
| 決定和原因 | `noctq_why.choices()` 從這件工作的 `options` 和送出的圖推出來。加新的選項時，在這裡加一句 |
| 工作台改了什麼 | `compared()` 把模型的回答和最後的字逐句比對，所以知道拿掉和加上哪些字，不知道是哪條規則做的。整份被換掉的回答不算 |
| 漏掉的有沒有寫 | `stands()` 只看整個詞有沒有出現在同一句裡，不懂意思。頁面寫「有／沒有找到同樣的字」，診斷把它和工作台記下的事實分開，請模型自己讀 |
| 不拖慢畫圖 | 工作只把一個小物件放進佇列，由一條背景執行緒寫檔。工作佔著工作台時，刪除用不等待的 `forget_soon()`。記不成時只寫一行日誌，不含內容 |
| 共用 | 相同的字只存一次。同一批的圖指向同一段補寫 |
| 刪除 | `purge()` 之後呼叫 `forget()`，檔案開著 `secure_delete`，並清空 WAL。清不掉時回覆 `record_left`，下次啟動時 `tidy()` 會再清 |
| 不進備份 | `noctq_daily.gather()` 只拿它認得的檔案。`tests/test_record.py` 的 `Backup` 會證明記號不在任何一份裡。**不要把這些表搬進 `board-history.sqlite3`，那個檔案會整份備份** |
| 讀不到 | 檔案被別的程式佔著時丟出 `Unread`，路由回答 503，和「沒有紀錄」分開。頁面會給「再讀一次」 |
| 路由 | `GET /api/jobs/{id}/record` 是全部步驟。指示只給名稱和長度，內容要另外用 `/record/text/{n}` 拿。`POST /api/records` 是給診斷用的短版。`shared` 是另外幾張圖用同一段字 |
| 頁面 | `record.js` 的純函式把步驟變成一列一列，測試是 `tests/record.test.cjs`。閱讀頁打開時才去拿，`/api/jobs` 的清單沒有多任何欄位 |
| 診斷 | 對話會整段存進歷史，歷史會備份，所以題目裡只放記號 `ORIGIN_MARK` 和圖的編號（`turn.record`）。`talkRoom.compose()` 送出前才用 `noctqRecord.wordsOf()` 換成內容。同名的指示只附一份全文，其他的只附不同的那幾行，見 `rulesText()` |

測試紀錄時用自己寫的指示。真的補寫規則只比對長度和雜湊，不要印出來，截圖時也不要展開。

## 一張圖改了什麼

整組的步驟、大圖下面的「之前、之後」，都從 `change.js` 拿資料。別的畫面要顯示一筆工作改了什麼時，也用它，不要再寫一份。

| 用什麼 | 做什麼 |
| --- | --- |
| `noctqChange.of(job)` | 使用者的句子、從哪張改的、和那一張不同的設定 |
| `noctqChange.pair(job, 寬, 高)` | 同一個位置的改之前和改之後，兩個 `canvas`。`now` 是算好之後的答案 |
| `noctqChange.old(job, 寬, 還要嗎)` | 改之前的圖。連線斷掉或程式正在重開時，隔 2、8、30 秒再拿，直到沒有人要。檔案真的不在就回答 `null` |
| `noctqChange.lost(id)` | 改之前的檔案已經不在。這時不提供「之前」、圓鈕和按住看底圖 |
| `noctqChange.lay(元素, job, 還要嗎)` | 把整張改之前的圖蓋上去。圖解碼後才出現，所以不會看到空的黑框 |
| `noctqChange.stepsIn()` | 把一組圖排成步驟。同一個 `batch` 而且同一張底圖是一步。沒有 `batch` 時，同一張底圖、同一句話、設定相同而且相鄰的也算一步。沒畫成的自成一步。`facts` 是整步共同的不同，`pics[].own` 是那一張自己的，`chance` 表示只差種子 |
| `noctqChange.fromOf(job)` | 從哪裡來。`after` 是還在等的那張，`other` 是另一組的圖，`gone` 只有整組都載入時才會回答 |
| `noctqChange.ownEach(jobs)` | 同一句的幾張各自有什麼：方向、補上的，或補寫的文字裡別張都沒有的句子 |
| `noctqVersions.create()` | 畫出步驟的清單。`board.js` 決定按下去做什麼 |

**哪裡變了**

- `differenceOf()` 比較兩張 256 像素的小圖。回答有六種：`none` 看不出、`tone` 只有整張的色調或明暗、`places` 有幾處、`many` 到處都有小地方、`much` 大半張、`whole` 整張。有位置時，`tone: true` 表示整張的色調也變了。
- 圖稍微移動不算改變。整張的顏色移動 6 階（`TONE`）以上才算 `tone`。約 50 對真的改圖裡，普通的局部修改會讓整張移動 0 到 5 階，所以不能設得更低。飽和度降一點、對比降 10% 因此仍是 `none`。
- 整張放大 0.5% 以上或加雜點時會標錯，這是已知的限制。
- 它在 12-28 用 81 對真的改圖量過，40 個單一位置的修改都標對地方。那些圖都是測試版自己畫的。照片、圈選、換畫風和一路改很多次的還沒有量。
- 一次只算一對，而且等瀏覽器有空、那一列靠近畫面時才算。答案留在記憶體裡，關掉網頁就沒了。
- 去背、放大、延伸不比較，前後都放完整的圖。
- 頁面不能寫「有照你的意思改」。它只知道哪裡變了。

**不能說錯的事**

- 新圖的 `options.negative` 前面有內建的英文清單，改圖沒有。`avoidOf()` 先拿掉那份清單。新圖和改圖之間只說多了什麼，不說少了什麼。
- 他手改過的字照送時，後來才加的「不要出現」可能沒有人讀到。工作的 `avoid_after` 記住是哪幾樣，`avoidOf()` 就不會說成「不要有」。
- 較早的圖沒有載入時，不能說底圖已刪除，張數和編號也要照整組算。清單由 `noctqVersions.lacksOlder()` 說少了幾張。
- 步數和尺寸要畫完才知道，所以同一批畫到一半時不拿它們分步驟。

**一個視窗，兩個位置**

整組的內容是同一份 DOM。平常在 `.batch-dialog`，寬 1000、高 560 以上時，步驟、圖片和選取都移到大圖左邊的 `.preview-rail`（`toRail()`、`leaveRail()`）。只有「看這一組」和「挑選」（`openBatch()`）仍然整頁打開。關掉時清空，不留圖片和觀察器。

大圖換到別張時會呼叫 `follow()`，清單標出那一張並捲到看得見的地方。大圖下面的文字由 `steady()` 保留這一組用過的最大高度，所以換張時圖不會跳動。

**每一張自己的方向**

`noctq_vary.says()` 和 `direction()` 用同一份選項，回傳最多兩個短名稱。`put_details()` 把它存成 `options.apart`，只有同一句的幾張新圖才有。在英文清單加一項時，`NAMES` 也要加一項，測試會檢查。畫圖和補寫都不讀 `apart`，舊版程式看到它也不受影響。

`SAYS` 的關鍵字認不出所有說法，例如「天剛亮」。所以 `direction()` 的每一行都寫明只在原句沒提到時才算，由讀得到原句的文字模型判斷。

頁面流程是 `history` 和 `history2`，純函式的測試是 `tests/change.test.cjs`。

### 圖上的對照線

`noctqCurtain.on(框, 圖, {zoom, changed, came, yields})` 把線放進一個圖框，回傳 `show()`、`go()`、`rest()`、`ready()`、`off()`、`along()`、`take()`、`difference()` 和 `layer`。`board.js` 的 `curtainOf(job)` 準備 `show()` 要的資料。算式是純函式，由 `tests/curtain.test.cjs` 測試。畫面由 `curtain` 到 `curtain4` 四個流程測試。`curtain4` 用一個小的轉送程式，讓圖晚到、斷線或不存在。

- 線的位置記成整張圖的幾分之幾。放大和移動時不改它，所以線留在螢幕上原來的地方。改之前的圖用同一個 `transform`。
- 只有圓鈕接手指。它是 `role="slider"` 的 `button`，所以既有的滑動、按住和放大都用 `closest('button')` 避開它。單張畫面的滑動另外用 `noctqCurtain.has()`。`zoom.join()` 讓圓鈕上的手指也算兩指之一。
- 從圓鈕開始、往上或往下的手指是給圖的。`yields()` 把它交給 `wireWipe()` 的 `begin()`，從它開始的地方算起。放大時交給 `wireCanvasZoom()` 的 `grab()`。
- 滑鼠按圓鈕不拿鍵盤焦點，所以接著打的字和方向鍵照舊。用 `Tab` 才會到圓鈕上。
- 圓鈕平常在圖的 72% 高。那裡有小的改變時，`handleHigh()` 選最近一個不擋住它的高度。所以圓鈕等 `places()` 回答後才出現，最多多等 0.7 秒。拉的時候，圓鈕也跟著手指上下移動。
- 兩個名字在圖的上緣。那個角落有改變時，`nameLies()` 讓名字移到同一邊的下緣。上下都有改變時留在上緣，拉的時候變淡。
- `go()` 也接受 `noctqChange` 的一個位置。線走到它的中間，它的框亮 1.2 秒，其他的框變淡。
- 在單張畫面用兩指放大時，`along()` 和 `take()` 把線帶到大圖，留在螢幕上同一個地方。縮回整張時，線如果在圖的左緣，就收起來。
- 手機橫放時，放大的圖會超出圖框，所以線可以走到螢幕邊。
- 圓鈕離螢幕左右邊緣至少 24 px，避開 Android 的返回手勢。線可以走到底，圓鈕會停在前面。
- 滑動換圖時，`wireWipe()` 的 `along` 讓線跟著圖走。
- 換圖時什麼都不載入。畫面靜下來 260 毫秒後，才拿 640 px 的改之前。手指或滑鼠碰到圓鈕時，再換成螢幕需要的大小。放大後又拉線時才換成原檔，只放大不會。
- 小圖拿到之後才比形狀。寬高比相差 1% 以內才有圓鈕。改圖時引擎把底圖拉成新的大小，所以用 `fill`。放大精修是置中裁切，所以用 `cover`。
- 底圖的檔案不在時，沒有圓鈕，也沒有訊息。瀏覽器的主控台仍會有 404。
- 對照視窗的名字在圖的上方，三種看法都留著同一列，所以視窗不會變高或變矮。只有一張讀得到時，就顯示那一張。

## 對話能讀多少

每一題都要帶上前面的對話，所以長的對話總有一天放不下。網頁在送出前先算，放不下時做得到多少算多少，並寫在頁面上。

- 上限（context）是 32768 個 token。Ollama 用模型檔的 `num_ctx`，沒有寫就用 `noctq_talk.CONTEXT`。Basalt 用這個模型自己的 `max-context`，沒有寫就用 `basalt_options` 的，見 `noctq_basalt.context()`。
- 一張圖算 `round(寬 / 32) × round(高 / 32) + 2`。Ollama 會把大圖縮到約 2116 以內。
- 指示（`noctq_talk.RULES`）留 800，見 `room.js` 的 `plan()`。改長了，`ui-logic.test.cjs` 會說。
- 對話送給 Basalt 的溫度等三項在 `noctq_basalt.TALKING`。`noctq.local.json` 的 `basalt_options` 或那個模型自己的設定有寫時，以設定檔為準。
- 文字的數量是估計。每次回答的最後一行帶著真正讀了多少（`read`）和上限（`context`），`talkRoom.learn()` 用它校正。結果存在瀏覽器的 `noctq.talkRoom`。
- 另外留 2048 給回答。會思考的模型再留 8192。
- `fitTalk()` 的順序：較早的圖改成只附提示詞，其他的圖縮小，最後才不附最早的幾題。最新的一題和診斷永遠都在。一次降到八成，才不會每一題都讓引擎從頭重讀。
- `asksOf()` 把還沒寫出第一個字就被打岔的題目，和下一題合成一題。它們一起算，也一起留下或拿掉。其中有診斷時，這一題永遠都在。
- Ollama 的請求帶 `truncate: false` 和 `shift: false`，所以它不會自己丟掉舊的內容。
- 引擎說太長時，伺服器回傳 `long: true`，模型留在顯卡上。網頁會少附一些，自動再問一次。

context 沒有改。以下是建議，數字是計算的結果，還沒有在顯示卡上實測：

| context | 一組圖能附幾張 1920 × 1088 的原大小（不思考 / 會思考） | 縮小後能附幾張 | 什麼時候用 |
| --- | --- | --- | --- |
| 32768 | 11 / 7 | 55 / 37 | 平常的對話，和十張左右的組 |
| 65536 | 26 / 23 | 127 / 109 | 常常診斷超過十張的組，又要看細節 |
| 131072 | 57 / 53 | 271 / 253 | 只建議 Basalt，要先實測 |

- 加大時，Basalt 同時設 `basalt_options.kv=int8`，自己的 Ollama 設環境變數 `OLLAMA_KV_CACHE_TYPE=q8_0`，多用的顯存會少一半。
- OpenCode 經過工作台用同一個模型時，要用同一個數字，不然模型會重新載入。
- 對話的指示（`RULES`）和寫給繪圖模型的提示詞都不需要加長。

## 設定的原則

- 程式碼裡不寫個人路徑、帳號或私人模型名稱。這些值放在 `noctq.local.json`。
- 新增設定時，同時更新 `noctq_config.py` 的預設值和 `noctq.example.json` 的說明。
- 更換模型檔案時，同時更新 `models.json` 的大小和 SHA-256。
