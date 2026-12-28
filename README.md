# Noct-Q Studio

在自己的 Windows 電腦上生圖與改圖的工作台。提示詞、圖片和歷史紀錄都留在本機。

![工作台的畫面：中間是剛改好的圖，下方是輸入框，右側是最近的成品。](docs/images/workbench.jpg)

**English summary.** Noct-Q Studio is a local image workbench for Windows. A small Python (aiohttp) server and a plain JavaScript page drive ComfyUI on your own NVIDIA GPU. It supports text-to-image, short prompts that a local model writes out, reference-based editing, region editing, outpainting, refining to 2K, background removal, transparent and seamless pictures, picture reading, server-side batches, live step previews, automatic checks of finished pictures, history and replay. Services listen on `127.0.0.1` only, and ComfyUI runs with `--offline`. The interface is in Traditional Chinese. Run `.\Setup-NoctQ.ps1` to check your machine and `.\Start-NoctQ.ps1` to start. Model files are not included. They are under the Qwen Research License, which allows non-commercial use only. The code in this repository is under the MIT License.

## 可以做什麼

- **畫圖**：一句話就能畫。本機的文字模型會先補上光線、構圖與材質。三段畫質，七種比例，一次最多 100 張。
- **改圖**：整張改、只改圈選的一塊，或用一到兩張參考圖。
- **畫風**：15 種內建畫風，也可以用自己的 10 到 30 張圖訓練，整個流程都在網頁完成。
- **處理成品**：放大精修到 2K、去背、延伸畫面。
- **檢查**：畫完後逐項核對有沒有照你的要求，漏掉的會自動再畫，比較好的那張放在前面。
- **管理**：歷史紀錄、搜尋、收藏、版本對照，以及用原設定再畫一次。
- **手機**：用手機的瀏覽器操作同一個工作台，走 Tailscale 的私人網路，見[從手機連線](docs/GUIDE.md#從手機連線)。
- **備份**：每天自動複製到另一顆硬碟或雲端硬碟的資料夾。設了密碼，全部都會先加密。沒有密碼時，歷史紀錄和畫好的圖不會放過去。重複的舊檔案會自動清掉。

## 文件

| 想知道 | 看這份 |
| --- | --- |
| 怎麼啟動與停止、模型放哪裡、每個功能怎麼用 | **[使用指南](docs/GUIDE.md)** |
| 怎麼用自己的圖訓練畫風 | [訓練自己的畫風](docs/TRAIN-STYLE.md) |
| 立體厚塗的日系插畫怎麼畫 | [日式 2.5D 畫風](docs/STYLE-2.5D.md) |
| 一張圖是怎麼生出來的 | [原理](docs/HOW-IT-WORKS.md) |
| 測試環境、測試指令與提交流程 | [開發說明](docs/DEVELOPMENT.md) |
| 已知問題與接下來要做的事 | [盤查結果](docs/AUDIT.md)、[下個版本](docs/NEXT.md) |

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

5. 啟動。在資料夾裡雙擊 `Start-NoctQ.cmd`，約 1 分鐘後會自動打開網頁。

   想在桌面放一個圖示，執行一次這個指令：

   ```powershell
   .\Start-NoctQ.ps1 -Shortcut
   ```

重啟、停止的做法見 [使用指南](docs/GUIDE.md#1-啟動重啟與停止)。有新版本時，雙擊 `Update-NoctQ.cmd`，見[更新](docs/GUIDE.md#更新)。

### 模型

模型不包含在這個專案裡。三個檔案都採用 [Qwen Research License](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE)，**只允許非商業用途**，也就是研究或評估。商業使用要另外向 Qwen 取得授權。下載前請先閱讀完整條款。

| 檔案 | ComfyUI 資料夾 | 來源 |
| --- | --- | --- |
| `NoctQ_V4_int8_convrot.safetensors` | `models/diffusion_models` | [Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1](https://huggingface.co/Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1) |
| `qwen3vl_8b_int8_convrot.safetensors` | `models/text_encoders` | [Comfy-Org/Qwen-Image-2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1) |
| `qwen_image_2.1_vae_bf16.safetensors` | `models/vae` | [Comfy-Org/Qwen-Image-2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1) |

每種檔案放哪裡、換模型的步驟見 [使用指南](docs/GUIDE.md#2-模型放在哪裡)。

### 8 步加速（選用）

加上一個 640 MiB 的 LoRA，文字生圖只要約三分之一的時間。設定好之後，放大精修會自動使用。作圖預設仍是完整步數，想要快時在「進階」把「步數」改成「加速」。

```powershell
.\Setup-NoctQ.ps1 --set turbo_lora=chatrlabs-omni-turbo-8step-fp32.safetensors --write --force
```

```powershell
.\Setup-NoctQ.ps1 --download
```

- 來源是 [chatrlabs/Qwen-Image-2.1-Uncensored-Omni-LoRA-v0.1](https://huggingface.co/chatrlabs/Qwen-Image-2.1-Uncensored-Omni-LoRA-v0.1)，放在 `models/loras`。它同樣只允許非商業用途。
- 清晰度和完整步數相當。顏色較濃，數量較容易畫錯，換種子時的構圖變化也較少。

### 換一個助手（選用）

讀圖、補寫與整理提示詞預設使用生圖的文字模型，不必另外安裝任何東西。想換模型時有兩種做法。設定好之後，可以在「設定」→「模型」隨時切換。

**做法一：第二個 8B 文字模型。** 例如去審查的 [NidAll/Qwen3VL-8B-Abliterated-INT8-ConvRot](https://huggingface.co/NidAll/Qwen3VL-8B-Abliterated-INT8-ConvRot)，8.7 GiB。它的格式和內建的相同。

兩者的實測差別很小：

| 項目 | Qwen3-VL 8B · ComfyUI | Qwen3-VL 8B Uncensored · ComfyUI |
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

訓練畫風時也可以用它寫描述和檢查描述。整批圖只載入一次，做完就讓出顯示卡。

```powershell
.\Setup-NoctQ.ps1 --set vision_model=模型名稱 --write --force
```

`--force` 會保留其他設定，並先備份舊檔。模型不在 Ollama 的預設資料夾時，再加上 `--set ollama_models=資料夾`。這裡要填實際的資料夾，填捷徑（symlink）時 Ollama 會找不到模型。

想多放幾個模型輪流選，每個再加一行，等號後面是選單上顯示的名字：

```powershell
.\Setup-NoctQ.ps1 --set vision_models.模型名稱=顯示的名字 --write --force
```

**做法三：Basalt 裡的模型，回答最快。**

[Basalt](https://github.com/jesdga95/basalt) 是另一個執行大模型的程式。它有專用的模型檔，副檔名是 `.basalt`。35B 的模型壓縮後可以整個放進 16 GB 的顯示卡，所以回答比 Ollama 快很多。模型檔很大，請先留下約 30 GB 的空間。

1. 下載 Basalt 的 Windows 版，解壓縮到一個固定的資料夾。
2. 照它的 README 安裝完：在那個資料夾執行一次 `uv sync`，再把 cuBLAS 的兩個 DLL 放到 `basalt.exe` 旁邊。執行 `basalt doctor` 可以檢查還缺什麼。
3. 下載能看圖的 `.basalt` 模型檔。檔名請只用英文、數字、`-`、`_` 和 `.`。
4. 把兩個路徑寫進設定，等號後面是選單上顯示的名字：

```powershell
.\Setup-NoctQ.ps1 --set basalt_exe=D:/Basalt/bin/basalt.exe --set basalt_models.D:/Basalt/models/模型檔.basalt=顯示的名字 --write --force
```

`basalt_options` 可以加上 Basalt 自己的設定。Qwen4-35B 建議加 `--set basalt_options.kv=int8`，對話用的記憶體會少一半。螢幕也接在同一張顯示卡時，加 `--set basalt_options.vram-reserve-mib=1000`，畫面比較不會卡。工作台預設一次最多讀 32768 個 token（`max-context`），並替電腦留下 4096 MiB 的記憶體（`ram-reserve-mib`），兩個都可以改。寫訓練圖的描述時，預設同時處理 4 張圖（`max-running`），填 1 就是一次一張，見[訓練說明](docs/TRAIN-STYLE.md#basalt-會同時處理-4-張圖)。

已經有設定檔，只想再加一個模型時，用這一行。它只改 `basalt_models`，別的設定一個字都不動，舊檔會先備份：

```powershell
.\Setup-NoctQ.ps1 --basalt-model D:/Basalt/models/模型檔.basalt --name 顯示的名字 --option spec=0 --option kv=int8
```

`--option` 是只給這個模型的 Basalt 設定，可以寫很多個，也可以不寫。它比 `basalt_options` 優先，別的模型不受影響。對同一個檔案再執行一次，會改它的名字或設定。

每個檔案要的設定不一樣，同一個模型的不同檔案也是。例如 Muse Glimmer 1.5 30B 的 3.00 bpw 檔案，在 16 GB 的顯示卡上要這些設定才載得進去：

```powershell
.\Setup-NoctQ.ps1 --basalt-model D:/Basalt/models/Muse-Glimmer模型檔.basalt --name Glimmer --option spec=0 --option kv=int8 --option max-context=32768 --option vram-reserve-mib=600 --option reasoning-wrap-up=bare
```

最後一項是給一定會先思考的模型用的。沒有選思考強度時，工作台會讓它馬上停止思考，直接回答。

重新啟動工作台，選單就會多出這個模型。你不用自己開 Basalt，第一次提問時工作台會啟動它，載入約 30 到 40 秒。要生圖或訓練時，工作台會先把它卸下。

Ollama 裡已經有的模型，用第一行加進選單。不想再用某個模型時，用第二行拿掉，Ollama 和 Basalt 的模型都可以。寫名稱裡的一段文字就可以，模型檔不會刪除。原本選它的地方，會改用第一個 Basalt 模型。沒有 Basalt 模型時，改用剩下的第一個 Ollama 模型：

```powershell
.\Setup-NoctQ.ps1 --ollama-model my-model:32k --name "顯示的名字"
.\Setup-NoctQ.ps1 --drop-model qwen3.6
```

工作台設定和訓練頁的選單都會列出來。沒有選別的時候，仍然使用 `vision_model` 那一個。

補寫、對話和訓練可以各選自己的模型和思考強度，見 [GUIDE](docs/GUIDE.md#選模型和思考強度)。新的訓練預設用哪一個，也在「設定」→「模型」選。沒有選過時，用設定檔的 `training_model`。已經建立的訓練不會跟著變：

```powershell
.\Setup-NoctQ.ps1 --set training_model=模型名稱 --write --force
```

## 設定

所有和電腦有關的設定都在 `noctq.local.json`，Git 會忽略這個檔案。每個鍵的說明在 [noctq.example.json](noctq.example.json)。

要自動備份畫風、訓練、歷史和畫好的圖，在網頁的「設定」選一個備份的位置，見[備份與還原](docs/GUIDE.md#6-備份與還原)。

請不要公開貼出 `--json` 的完整輸出，裡面有本機路徑。

## 完整本地端

| 元件 | 預設位址 | 說明 |
| --- | --- | --- |
| 工作台 | `127.0.0.1:18189` | 網頁介面與歷史紀錄 |
| ComfyUI | `127.0.0.1:18188` | 執行模型，以 `--offline` 啟動，停用雲端付費節點 |
| Ollama | `127.0.0.1:18190` | 選用，可以代替 Qwen3-VL 8B 讀圖與補寫。[OpenCode 等程式](docs/GUIDE.md#讓-opencode-等程式一起排隊)也可以透過工作台使用它 |
| Basalt | `127.0.0.1:18191` | 選用，用途和 Ollama 相同，回答比較快。第一次提問時才啟動，不留下對話紀錄 |

- 設定檔只接受 `127.0.0.1`，不能指到其他電腦。
- 只有安裝套件和下載模型時需要網路。
- 工作台沒有登入功能。請不要用反向代理或通訊埠轉送把它公開到網路上。要用手機操作，請用設定裡的[從手機連線](docs/GUIDE.md#從手機連線)。它預設關閉，打開後也只有你自己的 Tailscale 網路連得進來。

## 授權

- **這個專案的程式碼**：採用 [MIT License](LICENSE)。可以自由使用、修改與散布，只要保留授權聲明。
- **模型**：採用 Qwen Research License，只允許非商業用途。這和程式碼的授權是兩件事。
- **日系 2.5D 畫風檔**：Built with Qwen. 它在上面的模型上訓練，所以同樣採用 Qwen Research License，只允許非商業用途。授權全文附在 [下載頁](https://github.com/Dennis40816/noctq-studio/releases/tag/style-2.5d-v1)。
