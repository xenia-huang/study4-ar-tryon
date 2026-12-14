# Encode each captured scene with a caption band under the 1280x720 picture, then build both versions.
import json, os, subprocess, sys
FR = os.environ.get('FR', '/home/claude/video/frames')
MODE = os.environ.get('MODE', 'both')
OUT = os.environ.get('OUT', '/home/claude/video')
# The individual sites (IH, IL) are English only, so the individual video carries no Chinese.
# LANG_EN=1 with MODE=joint makes the English joint video (gesture_tutorial_joint_en.mp4) for JH-EN.
EN_ONLY = MODE != 'joint' or os.environ.get('LANG_EN') == '1'
JOINT_NAME = 'joint_en' if EN_ONLY else 'joint'
caps = json.load(open(f'{FR}/captions.json'))
caps.setdefault('title', {'title': 'Studio Store', 'zhTitle': '手勢教學', 'text': 'How to shop with your hands', 'zhText': '用雙手在鏡頭前購物'})
caps.setdefault('end', {'title': 'Ready?', 'zhTitle': '準備好了嗎？', 'text': 'Your 5 minutes start in the store.', 'zhText': '進入商店後開始計時 5 分鐘。'})
if EN_ONLY:
    for c in caps.values():
        c['zhTitle'] = ''; c['zhText'] = ''
scenes = ['title', 'pinch', 'color', 'light', 'partner', 'effects', 'remove', 'mic', 'emoji', 'end'] if MODE == 'joint' else ['title', 'pinch', 'color', 'light', 'effects', 'remove', 'end']
def esc(path): return path.replace(':', r'\:')
durations = {}
for s in scenes:
    c = caps[s]
    files = {}
    for key, text in [('l1', f"{c['title']}   {c.get('zhTitle','')}".strip()), ('l2', c.get('text', '')), ('l3', c.get('zhText', ''))]:
        f = f'{FR}/{s}/{key}.txt'; open(f, 'w').write(text); files[key] = f
    d = 0.0
    for line in open(f'{FR}/{s}/list.ffconcat'):
        if line.startswith('duration'): d += float(line.split()[1])
    fo = max(0, d - 0.3)
    font_b = os.environ.get('FONT_B', '/home/claude/video/fonts/NotoSansCJKtc-Bold.otf'); font_r = os.environ.get('FONT_R', '/home/claude/video/fonts/NotoSansCJKtc-Regular.otf')
    if EN_ONLY:
        # Two lines, centred in the caption band. A long second line shrinks to fit the 1280 px width
        # (Noto Sans runs about half an em per character).
        size2 = min(27, int(1220 / (0.5 * max(1, len(c.get('text', ''))))))
        draw = (
            f"drawtext=fontfile='{font_b}':textfile='{esc(files['l1'])}':fontsize=42:fontcolor=white:x=(w-text_w)/2:y=752,"
            f"drawtext=fontfile='{font_r}':textfile='{esc(files['l2'])}':fontsize={size2}:fontcolor=0xf3e7d8:x=(w-text_w)/2:y={812 + (27 - size2) // 2}"
        )
    else:
        draw = (
            f"drawtext=fontfile='{font_b}':textfile='{esc(files['l1'])}':fontsize=42:fontcolor=white:x=(w-text_w)/2:y=738,"
            f"drawtext=fontfile='{font_r}':textfile='{esc(files['l2'])}':fontsize=27:fontcolor=0xf3e7d8:x=(w-text_w)/2:y=794,"
            f"drawtext=fontfile='{font_r}':textfile='{esc(files['l3'])}':fontsize=27:fontcolor=0xffd9b0:x=(w-text_w)/2:y=834"
        )
    vf = f"fps=30,scale=1280:720,pad=1280:880:0:0:color=0x1c1815,{draw},format=yuv420p,fade=t=in:st=0:d=0.3,fade=t=out:st={fo:.3f}:d=0.3"
    tmp = f'{OUT}/tmp_{s}.mp4'
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{FR}/{s}/list.ffconcat', '-vf', vf, '-t', f'{d:.3f}',
                        '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30', tmp])
    if r.returncode: sys.exit(f'failed {s}')
    os.replace(tmp, f'{OUT}/scene_{MODE}_{s}.mp4')
    durations[s] = d
for name, lst in ([(JOINT_NAME, scenes)] if MODE == 'joint' else [('individual', [x for x in scenes if x != 'partner'])]):
    listfile = f'{OUT}/{name}.txt'
    open(listfile, 'w').write(''.join(f"file 'scene_{MODE}_{x}.mp4'\n" for x in lst))
    tmp = f'{OUT}/tmp_{name}.mp4'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listfile, '-c', 'copy', '-movflags', '+faststart', tmp], check=True)
    os.replace(tmp, f'{OUT}/gesture_tutorial_{name}.mp4')
    print(name, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f'{OUT}/gesture_tutorial_{name}.mp4'], capture_output=True, text=True).stdout.strip())
    # Scene start times, for config/session.json tutorialHoldCue (the hold cue covers the color scene).
    t, starts = 0.0, {}
    for x in lst:
        starts[x] = {'start': round(t, 3), 'end': round(t + durations[x], 3)}; t += durations[x]
    json.dump(starts, open(f'{OUT}/scenes_{name}.json', 'w'), indent=2)
    print(json.dumps(starts))
