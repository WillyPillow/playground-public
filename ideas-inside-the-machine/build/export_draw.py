# draw.json for exhibit 5C: the generator's export (gen_export2.py, mode full) with the stroke check (stroke_check.py) added.
# The verdict sentence was written by hand for the original run. The assertions stop it being attached to any other run.
import json, os
n=json.load(open('data/draw2_raw.json')); r=json.load(open('data/stroke_check.json'))
c=n['check']
assert c['exact']==0 and c['genMedian']<=c['humanMedian'] and c['genOver98']==23 and c['humanOver98']==29
last=n['pairs'][-1]; assert last.get('closest') and n['classes'][last['c']]=='bird' and len(last['gen'])==1
c['verdict']=('So the model’s drawings are no closer to its training set than a new person’s drawings are. '
  '23 of the model’s 1,600 scored above 98%, against 29 of the people’s. The closest pair of all is shown last: '
  'a bird drawn as a single wavy line. A drawing that simple has few ways to differ.')
n['start']=n['classes'].index('umbrella')
assert n['temp']==0.7 and n['topP']==1.0 and n['params']==1092193
# the stroke check: how many of the strokes it draws are found, slid anywhere on the page, among the training strokes
ex=[e for e in r['examples'] if n['classes'][e['c']]=='bicycle' and not e['closest']][0]
pr=[p for p in n['pairs'] if p['c']==ex['c'] and not p.get('closest')][0]
assert [len(s[0]) for s in pr['gen']]==ex['pts']
m,q=r['model'],r['people']
assert m['drawingsAllPasted']==0 and m['drawingsWith5plus']==m['drawings']==1600 and q['drawings']==1600
B=[]
for bm,bq in zip(m['buckets'],q['buckets']):
    assert bm['pts']==bq['pts']; B.append({'a':bm['pts'][0],'b':bm['pts'][1],'model':{'n':bm['n'],'found':bm['slid']},'people':{'n':bq['n'],'found':bq['slid']}})
n['pieces']={'train':r['trainingStrokes']//2,'n':1600,'buckets':B,
  'model':{'n':m['fivePlus']['n'],'found':m['fivePlus']['slid'],'near':m['fivePlus']['nearMedian']},
  'people':{'n':q['fivePlus']['n'],'found':q['fivePlus']['slid'],'near':q['fivePlus']['nearMedian']},
  'example':{'c':ex['c'],'strokes':pr['gen'],'twin':ex['slid']}}
json.dump(n,open('../full/draw.json','w'),separators=(',',':'),ensure_ascii=False)
print('bytes',os.path.getsize('../full/draw.json'))
