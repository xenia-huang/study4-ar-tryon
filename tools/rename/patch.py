# Replaces only the title scene of each tutorial video (old store name -> AR Store); the rest is copied unchanged.
import os, subprocess, sys
D = sys.argv[1]; FB = os.environ['FONT_B']; FR = os.environ['FONT_R']; FBZ = os.environ['FONT_BZ']; FRZ = os.environ['FONT_RZ']
def run(a, **k): return subprocess.run(a, check=True, capture_output=True, text=True, **k)
def esc(p): return p.replace(':', r'\:')
for v, zh in [('individual', False), ('joint_en', False), ('joint', True)]:
    src = f'{D}/orig_{v}.mp4'
    keys = run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', '-read_intervals', '0%8', src]).stdout.split()
    T = float(keys[1].strip(',')); n = round(T * 30)
    pix = run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', src]).stdout.strip().strip(',')
    lang = 'zh' if zh else 'en'
    # Fidelity check: the old-name render against the original title frame (top 1280x720).
    run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', '2', '-i', src, '-frames:v', '1', '-vf', 'crop=1280:720:0:0', f'{D}/frame_{v}.png'])
    ps = subprocess.run(['ffmpeg', '-i', f'{D}/frame_{v}.png', '-i', f'{D}/card_old_{lang}.png', '-lavfi', 'psnr', '-f', 'null', '-'], capture_output=True, text=True).stderr
    print(v, 'title ends at', T, 'frames', n, pix, 'match old render:', [l for l in ps.splitlines() if 'PSNR' in l][-1].split('PSNR')[-1].strip())
    if zh:
        l1 = 'AR Store   手勢教學'
        draw = (f"drawtext=fontfile='{FBZ}':textfile='{esc(D+'/l1.txt')}':fontsize=42:fontcolor=white:x=(w-text_w)/2:y=738,"
                f"drawtext=fontfile='{FRZ}':textfile='{esc(D+'/l2.txt')}':fontsize=27:fontcolor=0xf3e7d8:x=(w-text_w)/2:y=794,"
                f"drawtext=fontfile='{FRZ}':textfile='{esc(D+'/l3.txt')}':fontsize=27:fontcolor=0xffd9b0:x=(w-text_w)/2:y=834")
        open(f'{D}/l3.txt', 'w').write('用雙手在鏡頭前購物')
    else:
        l1 = 'AR Store'
        text = 'How to shop with your hands'; size2 = min(27, int(1220 / (0.5 * len(text))))
        draw = (f"drawtext=fontfile='{FB}':textfile='{esc(D+'/l1.txt')}':fontsize=42:fontcolor=white:x=(w-text_w)/2:y=752,"
                f"drawtext=fontfile='{FR}':textfile='{esc(D+'/l2.txt')}':fontsize={size2}:fontcolor=0xf3e7d8:x=(w-text_w)/2:y={812 + (27 - size2) // 2}")
    open(f'{D}/l1.txt', 'w').write(l1); open(f'{D}/l2.txt', 'w').write('How to shop with your hands')
    d = n / 30; fo = max(0, d - 0.3)
    vf = f"fps=30,scale=1280:720,pad=1280:880:0:0:color=0x1c1815,{draw},format={pix},fade=t=in:st=0:d=0.3,fade=t=out:st={fo:.3f}:d=0.3"
    run(['ffmpeg', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', '30', '-i', f'{D}/card_new_{lang}.png', '-vf', vf, '-frames:v', str(n),
         '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', pix, '-r', '30', f'{D}/title_{v}.mp4'])
    run(['ffmpeg', '-loglevel', 'error', '-y', '-ss', str(T), '-i', src, '-c', 'copy', '-avoid_negative_ts', 'make_zero', f'{D}/rest_{v}.mp4'])
    open(f'{D}/list_{v}.txt', 'w').write(f"file 'title_{v}.mp4'\nfile 'rest_{v}.mp4'\n")
    run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', f'{D}/list_{v}.txt', '-c', 'copy', '-movflags', '+faststart', f'{D}/gesture_tutorial_{v}.mp4'])
    dur = lambda f: run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout.strip()
    print(v, 'duration old', dur(src), 'new', dur(f'{D}/gesture_tutorial_{v}.mp4'))
