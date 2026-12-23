# Noct-Q Studio

在自己的 Windows 電腦上生圖與改圖的工作臺。提示詞、圖片和歷史紀錄都留在本機。

![工作臺的畫面：中間是剛改好的圖，下方是輸入框，右側是最近的成品。](docs/images/workbench.jpg)

**English summary.** Noct-Q Studio is a local image workbench for Windows. A small Python (aiohttp) server and a plain JavaScript page drive ComfyUI on your own NVIDIA GPU. It supports text-to-image, short prompts that a local model writes out, reference-based editing, region editing, outpainting, refining to 2K, background removal, transparent and seamless pictures, picture reading, server-side batches, live step previews, automatic checks of finished pictures, history and replay. Services listen on `127.0.0.1` only, and ComfyUI runs with `--offline`. The interface is in Traditional Chinese. Run `.\Setup-NoctQ.ps1` to check your machine and `.\Start-NoctQ.ps1` to start. Model files are not included. They are under the Qwen Research License, which allows non-commercial use only. No license has been chosen yet for the code in this repository.

## 可以做什麼

- 文字生圖，有三段畫質與七種比例。
- 用一到兩張參考圖改圖。
- 局部改圖：只修改選取的區域。
- 處理成品：放大精修到 2K、去背、延伸畫面，各按一下就好。
- 直接畫出透明背景的圖，或四邊接得起來的無縫圖樣。
- 短句補寫：只打「一碗拉麵」，本機的文字模型會先補上光線、構圖與材質，再生圖。改圖的短句也會先看圖再補寫。
- 生圖途中看得到逐步成形的預覽，也看得到真正送進模型的完整文字。
- 批次生圖：一次最多 100 張，關閉網頁也會繼續。
- 成品檢查：圖片可能有問題時，顯示「請確認」。
- 看圖核對：畫完後，本機的文字模型會看一次成品，逐項列出你的要求有沒有做到。不想用時可以在設定裡關閉。
- 自動補畫：核對出漏掉的東西時，工作臺會再畫一張。原本的提示詞不動，助手只補寫漏掉的東西在哪裡、多大、什麼樣子。只補一次，兩張都留著。可以在設定裡關閉。
- 歷史紀錄、搜尋、收藏，以及用原設定回放。
- 版本對照：同一張圖改出來的版本收成一組，勾選兩張可以左右對照，勾選一張可以和它的底圖對照。版本很多時，縮圖會自動變小，方便一次看完。
- 快速移除：圖庫、右側縮圖列與版本視窗裡，滑鼠移到圖上就有垃圾桶。按一下就移走，12 秒內可以按「復原」或 Ctrl+Z，之後也能從垃圾桶還原。
- 整組移除：圖庫裡標著「N 個版本」的那一格，按垃圾桶會移走整組，收藏的會留下。只想移走其中幾張時，打開版本視窗，勾選後再移；按住 Shift 可以選一整段，「全選」不會選到收藏的。
- 圖片分析、中英對照與提示詞整理。直接使用生圖的文字模型，不必另外安裝。

### 畫質與比例

文字生圖的輸出尺寸如下，單位是像素。

| 比例 | 草稿 | 高品質 | 極致（2K） |
| --- | --- | --- | --- |
| 16:9 | 1920 × 1080 | 1920 × 1080 | 2752 × 1536 |
| 9:16 | 864 × 1536 | 1088 × 1920 | 1536 × 2752 |
| 1:1 | 1152 × 1152 | 1440 × 1440 | 2048 × 2048 |
| 4:3 | 1344 × 1024 | 1664 × 1248 | 2400 × 1792 |
| 3:4 | 1024 × 1344 | 1248 × 1664 | 1792 × 2400 |
| 3:2 | 1408 × 928 | 1760 × 1184 | 2528 × 1696 |
| 2:3 | 928 × 1408 | 1184 × 1760 | 1696 × 2528 |

草稿的 16:9 會先生成 1536 × 864，再放大到 1920 × 1080。

在 RTX 5060 Ti 16 GB 上，模型載入後的生圖時間約為：

| 畫質 | 8 步加速 | 完整步數 |
| --- | --- | --- |
| 草稿 | 12 秒 | 25 秒 |
| 高品質 | 12 秒 | 37 秒 |
| 極致 | 28 秒 | 82 秒 |

「8 步加速」要另外裝一個 LoRA，見下面的說明。有它的時候，草稿不會比高品質快，直接用高品質就好。

改圖也使用這三段畫質，輸出尺寸跟著底圖走。1920 × 1080 的底圖結果如下：

| 畫質 | 單張底圖，1920 × 1080 | 加速 | 完整 | 兩張參考圖 | 加速 | 完整 |
| --- | --- | --- | --- | --- | --- | --- |
| 草稿 | 1376 × 768 | 13 秒 | 21 秒 | 1184 × 672 | 14 秒 | 19 秒 |
| 高品質 | 1920 × 1088 | 26 秒 | 33 秒 | 1536 × 864 | 24 秒 | 30 秒 |
| 極致 | 2048 × 1152 | 32 秒 | 38 秒 | 1920 × 1088 | 38 秒 | 47 秒 |

「極致」遇到 2K 的底圖時，會保留 2752 × 1536。加速約 62 秒，完整步數約 91 秒。

送出前，畫面會顯示預計尺寸與時間。

想知道背後的原理，請看 [一張圖是怎麼生出來的](docs/HOW-IT-WORKS.md)。

### 連續作圖

- 畫圖時可以先寫下一句，按「加入排隊」。前一件完成後，下一件會自動開始。關閉分頁或重啟工作台，排隊的工作都還在。
- 輸入框上方會顯示排了幾件、下一件是什麼。可以取消最後一件，也可以全部取消。圖庫裡也能取消其中一件。
- 按「停止」只停目前這一件，後面的會接著畫。
- 成品出來後，輸入框上方有三個下一步：「接著改這張」把成品設為底圖，「再來一張」用同樣設定換一個種子再畫，「畫新圖」移除底圖。
- 輸入框空白時按 ↑，會放回上一句。點一下圖片下方的原句，也會放回輸入框。

### 短句補寫

寫了提示詞，輸入框下方就會出現「自動補寫細節」，預設打開。它約多花 5 秒。

- 生圖時，你的原句一字不動，留在最前面。60 字以內的短句，後面接上一段完整的描述。更長的提示詞，後面只接還沒寫到的細節。
- 旁邊的選單決定補寫的長度：短句補成精簡約 50 字、一般約 150 字、詳細約 450 字。「詳細」會連寫四輪，約多花 20 秒，有些細節可能重複。整段提示詞最多 4,000 字。
- 「先看補寫」只補寫、不生圖。結果會放進輸入框，可以修改，也可以按「再補一輪」繼續加細節。之後送出時不會再自動補寫。

- 寫字的是已經在用的 Qwen3-VL 文字模型，不必另外下載，內容也不會離開這台電腦。
- 「資訊」欄會顯示你的原句。展開「送進模型的文字」可以看補寫後的完整描述，按「改寫這段再畫」可以修改後再生圖。
- 同一句話加上同一個種子，會得到同樣的描述與同樣的圖。
- 補寫失敗時，會用原句生圖，並在「資訊」欄說明。
- 改圖也會補寫。模型會先看底圖，寫清楚改完的樣子，以及哪些地方不變。
- 要改手的動作時，補寫會寫明移動的是哪一條手臂、它離開後原位看到什麼、另一隻手在哪裡。這樣比較不會多畫出一隻手。
  自己寫也一樣，例如「原本插在口袋的右手舉起來揮手，口袋那裡只看得到外套，左手不變，全身只有兩條手臂、兩隻手」。
- 寫字的模型拒絕回答時，會用原句生圖，不會把拒絕的句子拿去畫。

![左邊直接用短句生圖，右邊先補寫再生圖。兩邊的種子相同。](docs/images/short-prompt.jpg)

上圖由上到下的提示詞是「一碗拉麵」、「lighthouse in a storm」、「一間叫「晨光」的咖啡店門口」。

### 改畫風

輸入框下方的「畫風」有 15 種內建畫風，例如水墨畫、水彩、油畫與底片攝影。

- 有底圖時，選一種畫風就能送出，不必寫字。整張圖會照新畫風重畫，構圖與人物保留。
- 沒有底圖時，畫風會加在你的描述後面。
- 兩種情況都可以再加一句要求，例如選「水墨畫」，再寫「外面改成下雪」。
- 「自訂畫風」可以存自己的畫風，也可以從一張圖分析出畫風再存起來。它們會和內建畫風排在一起，也有預覽圖。
- 「柔和上色」會關掉細節銳化，皮膚和布料的漸層比較柔，適合厚塗與粉彩類的畫風。它只影響沒有附圖的新圖。
- 預覽圖預設是第一張參考圖。沒有參考圖時，用這個畫風畫出的第一張成品。想換的話，在「新增或修改」的「預覽圖」選一張圖，或按「用畫面上的成品」。
- 自訂畫風可以記住一到兩張參考圖。之後選這個畫風、寫一句話，就會照參考圖的畫法畫新圖。圖片可以選檔、貼上或拖進來，只存在這個瀏覽器。
- 有參考圖的畫風，前幾步只看你的文字，用來決定人物、姿勢和構圖。之後參考圖才加入，所以新圖學到的是畫法，不會照抄參考圖的內容。短句請保持「自動補寫細節」打開。
- 畫風的參考圖只用在畫新圖。改圖時只用畫風的文字。附參考圖時不讀「排除的內容」。
- 可以用自己的圖訓練畫風。在「畫風」選單按「訓練」，放 10 到 30 張圖，訓練後挑一份，它就會變成你的畫風。之後選它就會自動套用，不用附參考圖。訓練資料可以下載成一個備份，也可以匯入另一個工作台。畫風檔（LoRA）放在別的硬碟或雲端資料夾時，在「新增或修改」填路徑，就會複製一份到本機使用。做法、原理和判斷方法見 [訓練自己的畫風](docs/TRAIN-STYLE.md)。
- 想要立體厚塗的日系插畫，下載訓練好的 [日系 2.5D 畫風檔](https://github.com/Dennis40816/noctq-studio/releases/tag/style-2.5d-v1)，按「匯入備份或畫風檔」就能用。用法和其他做法見 [日式 2.5D 畫風](docs/STYLE-2.5D.md)。
- 選了「局部」時，只有選區會用這個畫風重畫。頭髮、臉或衣服不滿意時很好用。
- 選區不用描得很準。「局部」裡的「自動補齊漏選的地方」會把和選區相連、也跟著變了的部分一起換掉，例如換髮色時漏選的髮絲。只想改選區內時，請取消勾選。
- 放大精修不能同時改畫風。

![同一句「一隻紅狐狸坐在秋天的森林裡」，分別用 15 種內建畫風畫出來。](docs/images/styles.jpg)

### 處理成品

成品下方的「處理」有三個功能，都不必寫提示詞：

| 功能 | 做什麼 | 要注意的事 |
| --- | --- | --- |
| 放大精修 | 放大到約 2K，再把細節重畫一次 | 構圖不變，小字與花紋可能略有不同 |
| 去背 | 只留下主體，存成透明 PNG | 適合主體清楚的圖 |
| 延伸畫面 | 補出畫面以外的內容，換成另一種比例 | 原圖的像素會貼回去，不會重畫 |

延伸畫面也可以附上一句話，例如「改成下雪的夜晚」。這時整張圖都會重畫。

生圖時，「更多」裡的「背景」可以改成透明或無縫圖樣。無縫圖樣完成後，按「平鋪」可以檢查接縫。

### 送進模型的文字

程式會替你的句子加上一些內容，例如補寫的細節、去背的說明，或延伸畫面的標示。生圖途中，畫布上會顯示這段完整文字。完成後，「資訊」欄也會保留。

### 批次

批次由工作臺的伺服器執行，重新整理或關閉網頁都不會中斷。你可以只取消後面的圖片，讓目前這張做完。停止目前這張，或其中一張失敗時，整批就會結束。按「停止」後，剛送出的提示詞會回到輸入框。輸入框裡已經有新的內容時，不會蓋掉它。工作臺本身關閉時，批次就會結束。

### 成品檢查

每張圖完成後，工作臺會檢查幾種常見問題：

- 畫面全黑、只有單色，或像雜訊。
- 改圖後看不出改動，或整張圖都換掉。
- 整張圖過曝，或沒有要求修改的地方變色、位移。
- 選區邊界明顯，或選區比周圍模糊。

檢查只提出提醒，不會刪除圖片，也不能判斷成品是否符合你的指令。請自己看過再使用。

### ComfyUI 當掉時

啟動腳本用 `noctq_supervise.py` 看管 ComfyUI。ComfyUI 異常當掉時，它會自動重新啟動，工作臺會把中斷的那張圖重送一次。10 分鐘內當掉 3 次，就不再重新啟動。這時請查看 `logs` 資料夾。

如果 ComfyUI 沒有留下錯誤訊息就消失，請先更新到 0.49 以上。驗證用的電腦在 0.47 會這樣當掉，更新後跑了一百多次都正常。

不能更新時，可以關掉兩項搬運加速。代價是每次補寫會從 5 秒變成 20 秒。

```json
"comfy_args": ["--disable-async-offload", "--disable-pinned-memory"]
```

### 讓 ComfyUI 更快

ComfyUI 0.49 以上可以加這兩個參數。`Setup-NoctQ.ps1` 第一次寫設定檔時會自動填好。

```json
"comfy_args": ["--use-ck-attention", "--vram-headroom", "1.5"]
```

- `--use-ck-attention`：換上為 INT8 模型寫的注意力計算，成品看不出差別。
- `--vram-headroom 1.5`：留 1.5 GB 顯存給桌面和其他程式，平常不會變慢。不留的話，畫 2K 大圖時顯存可能超出，Windows 會把一部分搬到主記憶體。實測精修的取樣從 13 秒變成 50 到 200 秒。

不要再加 `--fast`。它會讓省步驟的功能失效，而且沒有錯誤訊息。

### 電腦記憶體

狀態面板的「電腦記憶體」顯示還能用多少。ComfyUI 會把模型與參考圖的計算結果放在這裡。

- 平常留 8 GB 以上，改圖就不會變慢。2752 × 1536 的改圖要留約 12 GB。
- 不夠時，每一步都要重算參考圖。成品一樣，時間多一半左右。
- 剩不到 3 GB 時，工作臺會提醒。關掉不用的大程式就會恢復。

### 共用顯示卡

GPU 租約讓同一時間只有一個環境使用顯示卡。例如日常環境正在生圖時，測試環境會排隊等待。

- 共用同一張顯示卡的環境，`gpu_lease_dir` 要指到同一個資料夾。預設是 `~/.noctq/gpu`。
- 租約只協調 Noct-Q 的環境，管不到遊戲或其他程式。
- 其他程式占用的顯存超過 `gpu_admission_mib` 時，工作臺不會送出，並說明原因。

## 完整本地端

| 元件 | 預設位址 | 說明 |
| --- | --- | --- |
| 工作臺 | `127.0.0.1:18189` | 網頁介面與歷史紀錄 |
| ComfyUI | `127.0.0.1:18188` | 執行模型，以 `--offline` 啟動，停用雲端付費節點 |
| Ollama | `127.0.0.1:18190` | 選用，可以代替內建模型讀圖與補寫 |

- 設定檔只接受 `127.0.0.1`，不能指到其他電腦。
- 只有安裝套件和下載模型時需要網路。
- 工作臺沒有登入功能。請不要用反向代理或通訊埠轉送把它公開到網路上。

## 硬體與軟體需求

| 項目 | 驗證過的環境 | 備註 |
| --- | --- | --- |
| 系統 | Windows 11 | 只支援 Windows |
| GPU | NVIDIA RTX 5060 Ti 16 GB | 更小的 VRAM 沒有驗證過 |
| 記憶體 | 64 GB | 更小的容量沒有驗證過 |
| 磁碟 | 模型約 16.1 GiB | 建議另外保留 10 GiB |
| Python | 3.13 | 需要 aiohttp、Pillow、numpy |
| ComfyUI | 0.49.0 | 必須支援 `--offline` |

## 第一次安裝

以下指令在專案資料夾的 PowerShell 執行。如果系統不允許執行腳本，先執行 `Set-ExecutionPolicy -Scope Process Bypass`，它只影響目前的視窗。

1. 安裝 [ComfyUI](https://github.com/Comfy-Org/ComfyUI)。Windows 可攜版已經包含 Python 和需要的套件。

2. 檢查環境。把路徑換成你的 ComfyUI，也就是含有 `main.py` 的資料夾。這個步驟只檢查，不會改動任何東西。

   ```powershell
   .\Setup-NoctQ.ps1 --set comfy_dir=D:\ComfyUI_windows_portable\ComfyUI
   ```

3. 確認結果後，寫出設定檔 `noctq.local.json`。

   ```powershell
   .\Setup-NoctQ.ps1 --set comfy_dir=D:\ComfyUI_windows_portable\ComfyUI --write
   ```

4. 準備模型。請先閱讀下方模型頁的授權，再下載。

   ```powershell
   .\Setup-NoctQ.ps1 --download
   ```

   下載可以中斷，再執行一次就會續傳。完成後會核對 SHA-256。你也可以自己下載，再放進對應的資料夾。

每一項檢查會顯示 `OK`、`WARN` 或 `FAIL`，並附上下一步。`FAIL` 要先處理，`WARN` 是提醒。

### 模型

模型不包含在這個專案裡。三個檔案都採用 [Qwen Research License](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE)，**只允許非商業用途**，也就是研究或評估。商業使用要另外向 Qwen 取得授權。下載前請先閱讀完整條款。

| 檔案 | ComfyUI 資料夾 | 來源 |
| --- | --- | --- |
| `NoctQ_V4_int8_convrot.safetensors` | `models/diffusion_models` | [Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1](https://huggingface.co/Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1) |
| `qwen3vl_8b_int8_convrot.safetensors` | `models/text_encoders` | [Comfy-Org/Qwen-Image-2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1) |
| `qwen_image_2.1_vae_bf16.safetensors` | `models/vae` | [Comfy-Org/Qwen-Image-2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1) |

### 8 步加速（選用）

加上一個 640 MiB 的 LoRA，文字生圖只要約三分之一的時間。設定好之後預設使用。要用完整步數時，在「更多」→「進階」把「步數」改成「完整」。

```powershell
.\Setup-NoctQ.ps1 --set turbo_lora=chatrlabs-omni-turbo-8step-fp32.safetensors --write --force
```

```powershell
.\Setup-NoctQ.ps1 --download
```

- 來源是 [chatrlabs/Qwen-Image-2.1-Uncensored-Omni-LoRA-v0.1](https://huggingface.co/chatrlabs/Qwen-Image-2.1-Uncensored-Omni-LoRA-v0.1)，放在 `models/loras`。它同樣只允許非商業用途。
- 清晰度和完整步數相當。顏色較濃，數量較容易畫錯，換種子時的構圖變化也較少。

### 換一個助手（選用）

讀圖、補寫與整理提示詞預設使用生圖的文字模型，不必另外安裝任何東西。想換模型時有兩種做法。設定好之後，可以在「設定」→「進階」隨時切換。

**做法一：第二個 8B 文字模型。** 例如去審查的 [NidAll/Qwen3VL-8B-Abliterated-INT8-ConvRot](https://huggingface.co/NidAll/Qwen3VL-8B-Abliterated-INT8-ConvRot)，8.7 GiB。它的格式和內建的相同。

兩者的實測差別很小：

| 項目 | 內建 8B | 去審查 8B |
| --- | --- | --- |
| 11 句改寫，含戰爭、槍枝與血跡 | 沒有拒絕 | 沒有拒絕 |
| 載入後每句時間 | 約 4 秒 | 約 4 秒 |
| 剛畫完圖的第一句 | 約 6.5 秒 | 約 11 秒 |
| 看圖核對 72 題，抓到沒照做的圖 | 37／39 | 37／39 |
| 看圖核對 72 題，誤報 | 0／33 | 1／33 |

所以內建的模型沒有拒絕你的題材時，不需要更換。

```powershell
.\Setup-NoctQ.ps1 --set helper_clip=qwen3vl_8b_abliterated_int8_convrot.safetensors --write --force
```

```powershell
.\Setup-NoctQ.ps1 --download
```

它只負責寫字與讀圖。繪圖仍然使用原本的文字模型，所以同一個種子會畫出同樣的圖。它和內建的模型輪流使用顯存，所以剛畫完圖的第一句會慢約 5 秒。

**做法二：Ollama 裡的模型。**

安裝 [Ollama](https://ollama.com/)，下載一個有 vision 能力的模型，再指定模型名稱。模型比顯存大時會明顯變慢。

```powershell
.\Setup-NoctQ.ps1 --set vision_model=模型名稱 --write --force
```

`--force` 會保留其他設定，並先備份舊檔。

## 日常啟動

```powershell
.\Start-NoctQ.ps1
```

它會啟動 ComfyUI 和工作臺，然後開啟網頁。已經在執行的服務會保留，不會重複啟動。不想自動開網頁時，加上 `-NoBrowser`。

啟動失敗時，先看 `logs` 資料夾，再執行 `.\Setup-NoctQ.ps1`。

### 一鍵重啟前後端

```powershell
.\Restart-NoctQ.ps1
```

它會重啟這個資料夾的工作臺和 ComfyUI，等兩個都就緒後顯示網址。完成後，在網頁按 `Ctrl+F5`。

- 正式版和測試環境用同一個檔案。要重啟哪一個，就在那個資料夾裡執行。腳本依 `noctq.local.json` 判斷該用哪種方式啟動。
- 有工作在執行或排隊時，它會拒絕重啟，也不會停止任何服務。確定要中斷工作時，加上 `-Force`。
- 埠被別的程式占用時，它會直接停下來，不關閉那個程式。
- 它不重啟 Ollama。

### 重新載入

**前端**：改了 `board_ui` 裡的網頁檔案時，不必重啟。在工作臺的網頁按 `Ctrl+F5`，就會載入新版。

**後端**：改了 `noctq_*.py` 或 `noctq.local.json` 裡的工作臺設定時，要重啟工作臺。先等目前的圖完成，再執行這一行：

```powershell
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {$_.CommandLine -like "*$PWD\noctq_board.py*"} | ForEach-Object {Stop-Process -Id $_.ProcessId -PassThru | Wait-Process}; .\Start-NoctQ.ps1 -NoBrowser
```

它只重啟這個資料夾的工作臺，ComfyUI 會繼續執行。完成後，在網頁按 `Ctrl+F5`。測試環境由 `Start-Test.ps1` 啟動，不適用這一行。

## 設定

所有和電腦有關的設定都在 `noctq.local.json`，Git 會忽略這個檔案。每個鍵的說明在 [noctq.example.json](noctq.example.json)。

請不要公開貼出 `--json` 的完整輸出，裡面有本機路徑。

## 測試環境與開發

測試環境使用自己的資料夾、埠和歷史紀錄，不會碰到日常使用的資料。建立方式、測試指令和提交流程見 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

已知問題與修正狀態見 [docs/AUDIT.md](docs/AUDIT.md)。下個版本要做的事見 [docs/NEXT.md](docs/NEXT.md)。

## 授權

- **這個專案的程式碼**：採用 [MIT License](LICENSE)。可以自由使用、修改與散布，只要保留授權聲明。
- **模型**：採用 Qwen Research License，只允許非商業用途。這和程式碼的授權是兩件事。
- **日系 2.5D 畫風檔**：Built with Qwen. 它在上面的模型上訓練，所以同樣採用 Qwen Research License，只允許非商業用途。授權全文附在 [下載頁](https://github.com/Dennis40816/noctq-studio/releases/tag/style-2.5d-v1)。
