# 一起開發 Noct-Q 的共用規則

給每一個工作階段、子代理和 Codex。這裡只寫踩過的坑，和怎麼不再踩到。
程式怎麼運作、怎麼測試，見 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。電腦上另有 `CLAUDE.md` 時，它的規則優先。

<!-- every agent -->
開始前要知道的事：

1. 每個指令先 `cd "<你的工作樹的絕對路徑>" || exit 1`。shell 的目前資料夾會自動換回主資料夾，那裡是另一個分支。
2. 不連、不讀、不結束正式版。它的埠是 18188、18189、18190、18191、18886。只查訓練進度時，用 `python tools/training_progress.py 18189`。
3. 標題有「Claude do not read」的提交，不看內容、檔名和統計。含有它的分支（例如 `main`），檔案也不讀、不搜尋。
4. `app/noctq_prompt.py` 和 `app/noctq_expand.py` 有 OWNER-LOCK 段落，不讀也不改。搜尋也算讀取。看這兩個檔用 `python tools/open_lines.py <檔案> --find "<正規表示式>" -C 3`。
5. 不用沒有標記的 `git stash`，也不用 `git stash pop`。所有工作樹共用同一疊。改成先提交一個 WIP commit。
6. 只用 PID 結束自己啟動的程式，不用名稱結束。
7. 產品不自行加上擋住、拒絕、縮減或過濾的限制。需要時寫進報告，由 owner 決定。
8. 提交前執行 `python tools/check_repo.py`，提交之後、推送之前執行 `python tools/scan_private.py --untracked --commits`。掃描和推送可以寫成一行：`python tools/scan_private.py --untracked --commits && git push …`。
9. 測完就刪掉自己的實測圖、截圖和短片。回報時寫清楚哪些測過、哪些沒測。

派工給子代理或 Codex 時，請他先讀這一份，並寫明工作樹的絕對路徑。
<!-- end -->

## 自動檢查

| 工具 | 什麼時候執行 | 做什麼 |
| --- | --- | --- |
| `tools/guard.py` | Claude Code 的 hook：每個指令、讀檔、搜尋、改檔之前，以及改檔之後 | 擋下面標「擋」的動作，並寫出該改用什麼做法 |
| `tools/check_repo.py` | 整套測試、CI、改檔之後、提交之前 | 找忘了登記、忘了寫說明、失效的連結 |
| `tools/scan_private.py` | 提交之後、推送前自己執行，CI 也會執行 | 找個人資料和憑證，並記下掃描過的那個提交 |
| `tools/open_lines.py` | 要看有鎖定段落的檔案時 | 略過鎖定段落，行號不變 |
| `tests/alone.py` | 測試寫設定檔時 | 設定裡少寫一個位址，或位址是正式版的埠，測試會立刻停下來說明。自己寫設定檔的測試要呼叫 `alone.own_ports()` |

- hook 的設定在 `.claude/settings.json`。子代理的指令也會經過它。
- Claude 桌面版的工作樹工作階段讀的是**主資料夾**的這個檔，不是工作樹裡的。所以改了設定，要等它進到主資料夾才會生效。
- Codex、自己開的終端機，以及寫在腳本檔裡面的指令不會經過 hook。那時只能靠規則、測試和 CI。
- 較舊的分支沒有這些工具。用主資料夾的那一份，寫絕對路徑，例如 `python "<主資料夾>/tools/check_repo.py" --root .`。hook 的訊息會直接寫出路徑。
- 不能讀這份檔時（例如在 `main` 上），用 `python "<主資料夾>/tools/guard.py" rules` 印出來。
- hook 抓不到的讀取方式，只能靠規則 3 和 4：
  - 先複製或轉存再讀、腳本裡面的讀檔、`gh` 顯示的差異、從 `main` 取出的檔案。
  - PowerShell 用指令組出來的路徑，例如 `Get-Content (Join-Path app x.py)`，以及用逗號連在一起的幾個檔。
  - .NET 的其他讀法，例如 `StreamReader`。hook 只認得 `[IO.File]` 的 `ReadAllText`、`ReadAllLines` 這一類。同一段指令也用 `WriteAll…`、`Set-Content` 或 `Out-File` 寫回同一個檔時，當成改檔，不擋。
  - 路徑先放進變數，例如 `$f = (Resolve-Path x.py); [IO.File]::ReadAllText($f)`，或 `Get-Content $f`。
  - 用另一個 Git 指令找出檔案，例如 `git cat-file -p $(git rev-parse :app/noctq_expand.py)`。
- hook 抓不到的結束方式，只能靠規則 6：先把 PID 存成檔案再讀回來，或名稱放在它查不到的變數裡，例如 `$p = Get-Process; $p = $p | ? Name -eq python; $p | Stop-Process`。`Get-WmiObject` 的 `.Terminate()` 也抓不到。篩選寫成 `"python" -eq $_.ProcessName` 或 `$_.ProcessName.StartsWith("python")` 時，它也認不出來。用腳本檔名、路徑、參數或父程式篩選時，它會放行，請自己確認那是你啟動的。
- 正式版的資料夾只能靠規則 2。主資料夾有 `.closed-folders.local` 時，hook 會擋讀檔工具讀裡面寫的資料夾，一行一個。Git 會忽略這個檔，由維護者建立。
- hook 自己出錯時不會擋住工作，只會說「沒有查成」。看到時請自己確認，並回報。
- hook 擋錯時，先照訊息的做法完成工作，再把那個指令加進 `tests/test_guard.py` 的 `runs` 並修好它。不要換一種寫法繞過去。
- 整個關掉：啟動 Claude Code 前設環境變數 `NOCTQ_GUARD=0`。這由 owner 決定。

## 測試

| 坑 | 為什麼會發生 | 怎麼避免 | 誰檢查 |
| --- | --- | --- | --- |
| 測到或讀到別的分支 | `cd` 失敗後，後面的指令照跑 | 用絕對路徑加 `\|\| exit 1` | `guard.py` 擋不存在的資料夾。`run_all.py` 第一行印出資料夾、分支和提交 |
| 測試連到正式版 | 沒寫的位址會用預設值，預設值就是正式版的埠 | 測試檔先 `import alone` 再載入程式。要服務時用 `lab.py` 的 `Environment` | `check_repo.py`、`alone.own_ports()`。`guard.py` 擋沒有設定檔就啟動工作台 |
| 分不清壞掉還是太忙 | 電腦忙時，看時間的流程會逾時 | 看 `run_all.py` 最後的結果。它會把失敗的測試單獨再跑一次 | 單獨跑會過的標成 `UNSTEADY`，仍要找時間修。它也可能是兩個測試搶同一個檔或埠 |
| 拖慢電腦 | 每個工作樹各開各的瀏覽器 | 名額由 `tests/programs.py` 的 `place()` 管。維護用的電腦上，全機最多 6 個，寫在共用的 `room` 檔。不要設環境變數繞過它。整套測試只由維護者跑 | `place()` 會排隊 |
| 改了預設值，許多測試一起失敗 | 測試默默依賴舊的預設 | 測試自己寫明需要的設定，例如模型、步數、張數。改預設值時先搜尋誰在用 | 只能靠規則 |
| 新的頁面流程從來沒跑過 | 忘了登記在 `tests/test_page.py` | 加流程時一起登記 | `check_repo.py` |
| `node --test tests/` 失敗 | Node 22 不接受資料夾 | `node --test "tests/*.test.cjs"` | 只能靠規則 |
| 留下程式、佔住埠 | 測試中斷後沒有收乾淨 | 用 `Together().run()` 或 `Service` 開程式。自己開的背景服務記下 PID 和埠 | 測試結束時一起結束。`guard.py` 擋用名稱結束程式 |

## 命令列

| 坑 | 怎麼避免 | 誰檢查 |
| --- | --- | --- |
| Bash 的 heredoc 改掉反斜線 | 含反斜線的腳本先寫成檔案再執行 | 只能靠規則 |
| Python 看不懂 `/c/…` 和 `/tmp/…` | 寫 `C:/…`。當成參數傳入時，Git Bash 會自動換，寫在程式碼裡不會 | 只能靠規則 |
| `python_embeded` 找不到同資料夾的模組 | 腳本開頭自己加 `sys.path.insert(0, …)` | 只能靠規則 |
| 從上層資料夾搜尋 | 只搜尋自己工作樹裡的 `app`、`board_ui`、`tests`。`cache` 底下有所有人的工作樹 | `guard.py` 擋 |
| 差異帶出鎖定段落 | 排除那兩個檔：`-- . ":!app/noctq_prompt.py" ":!app/noctq_expand.py"`。要看它們時用 `git -c diff.default.xfuncname="^-$" diff -U0`，因為標題列也會帶出上面的一行 | `guard.py` 擋真的會印出段落的差異 |
| `git blame` 帶出不能看的提交 | 用 `git log --format="%h %ad %s" -- <檔案>`，再讀目前的檔案 | `guard.py` 擋 |

## 命名與介面

| 規則 | 誰檢查 |
| --- | --- |
| 同一件事在畫面、程式和文件用同一個名稱。改名時，先搜尋 `board_ui`、`docs`、`tests` 裡的舊名稱，一起改 | 文件提到的檔名由 `check_repo.py` 檢查，其他靠規則 |
| 模型寫成英文的「模型 · 引擎」，例如 `Qwen4 · Basalt`。名稱由 `app/noctq_names.py` 組成 | `check_repo.py` 只找 `board_ui` 裡的舊名稱，其他靠規則 |
| 畫面上不出現內部代號、函式名和工作代號 | 只能靠規則 |
| 間距用 `--s1` 到 `--s6`，見 [Page spacing](docs/DEVELOPMENT.md#page-spacing) | `tests/spacing.test.cjs` 和流程 `gaps` |
| 游標放進文字欄位時用 `caret()`，不直接用 `focus()` | 流程 `keyboard` |
| 新畫面在 360×740、390×844、1440 和 1920 寬都要看過 | 流程 `gaps` 只檢查一部分 |

## 檔案與文件

| 坑 | 怎麼避免 | 誰檢查 |
| --- | --- | --- |
| 新的網頁檔案沒有載入 | 主頁：`board_ui/index.html` 和 `app/noctq_board.py` 的 `ASSETS`。影片頁：`board_ui/video.html` 和 `app/noctq_video.py` 的 `FILES` | `check_repo.py` |
| 沒人知道一個檔案做什麼 | 每個檔案在開頭用一兩句話說明 | `check_repo.py` 檢查 `app`、`board_ui`、`tests`、`tools` |
| 新設定沒有說明 | 同時改 `app/noctq_config.py` 的 `DEFAULTS` 和 `noctq.example.json`，並寫一行說明 | `check_repo.py` |
| 改了功能，說明沒改 | 畫面、按鈕名稱或操作有變時，同一個提交更新 `docs/GUIDE.md`。機制有變時更新 `docs/DEVELOPMENT.md` | 提交時提醒一次，內容對不對靠人看 |
| 文件連到不存在的檔案或標題 | 改名、刪除時一起改。大小寫要一樣，因為 GitHub 會分 | `check_repo.py` |
| 公開的 repo 出現姓名、私人路徑或憑證 | 文件裡寫角色，不寫人名。路徑寫通用的例子 | `scan_private.py`。`guard.py` 擋沒掃描過的推送 |
| 工作樹裡的掃描沒有檢查個人字詞 | 字詞清單只在主資料夾。掃描器現在會自己去那裡找 | `scan_private.py` |

## 量測

- 使用顯示卡時，`LEASE.hold()` 帶 `uses={'model': …, 'use': '測試'}`，頁面才寫得出是誰在用。
- 改圖的實測，種子要和底圖不同。相同時會照抄原圖，看起來像改不動。
- 只收集資料的實測，寫成 `tools/measure.py` 的計畫，再排進佇列。斷網時它會繼續做，見[不用網路的實測](docs/DEVELOPMENT.md#不用網路的實測)。
- 比較速度時，條件要一樣。四題同時的時間不能和一次一題比。
- 結論寫清楚張數和條件。只測一張的結果不能當成規則。

## 加一條規則

同一個坑踩到第二次，就加在這裡。能用程式檢查的，寫進 `tools/check_repo.py`（檔案的狀態）或 `tools/guard.py`（指令），並在測試裡各放一個抓得到和一個不該誤報的例子。
