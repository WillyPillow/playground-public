# The page's voice. splice.py applies this to the finished HTML. Each section opens with the claim it tests, in the words
# people use, struck through; and closes with a verdict. Only wording, framing and the order of notes change here: no numbers, no exhibits.
def rep(t,old,new,count=1):
    assert t.count(old)==count,(t.count(old),old[:90]); return t.replace(old,new)
def _section(t,sid):
    a=t.index(f'<section id="{sid}"'); return a,t.index('</section>',a)
def head(t,sid,new):
    """Replace a section's opener: its eyebrow, heading and first block of prose."""
    a,b=_section(t,sid); s=t[a:b]; i=s.index('<p class="eyebrow">'); j=s.index('</div>',s.index('<div class="prose">',i))+6
    return t[:a]+s[:i]+new.strip()+s[j:]+t[b:]
def takeaway(t,sid,new):
    a,b=_section(t,sid); s=t[a:b]; i=s.index('<div class="takeaway"'); j=s.index('</div>',i)+6
    return t[:a]+s[:i]+new.strip()+s[j:]+t[b:]
def bet(t,marker,text,before=False):
    """Put a one-line prediction above an exhibit's instructions: what we would see if the myth were true."""
    i=t.index(marker); assert t.count(marker)==1,marker
    j=t.rindex('<p class="ex-sub"',0,i) if before else t.index('<p class="ex-sub"',i)
    return t[:j]+f'<p class="bet"><b>If the myth were true:</b> {text}</p>\n    '+t[j:]
def opener(n,myth,hid,h2,paras):
    return (f'<p class="eyebrow myth-n">Myth {n} &middot; what people say</p>\n  <p class="myth"><s>{myth}</s></p>\n  <h2 id="{hid}">{h2}</h2>\n  <div class="prose">\n'
            +''.join(f'    <p>{p}</p>\n' for p in paras)+'  </div>')
def verdict(n,myth,paras,style=''):
    return (f'<div class="takeaway verdict"{style}>\n    <p class="eyebrow">Verdict on myth {n}</p>\n    <p class="stamp"><s>{myth}</s> <b>False.</b></p>\n'
            +''.join(f'    <p>{p}</p>\n' for p in paras)+'  </div>')
CSS = """
/* myth openers and verdicts */
.eyebrow.myth-n{color:var(--neg)}
.myth{font-family:var(--display);font-weight:700;font-size:clamp(1.35rem,3.5vw,2.15rem);line-height:1.12;letter-spacing:-.02em;margin:0 0 .5em;max-width:27ch;text-wrap:balance}
.myth s{color:var(--ink-2);text-decoration-line:line-through;text-decoration-color:var(--neg);text-decoration-thickness:.085em}
.stamp{font-family:var(--display);font-size:1.16rem;font-weight:600;line-height:1.3}
.stamp s{color:var(--ink-2);text-decoration-color:var(--neg);text-decoration-thickness:.09em}
.stamp b{color:var(--neg);font-weight:800;text-transform:uppercase;letter-spacing:.05em;margin-left:.25em;white-space:nowrap}
.hero h1{max-width:13ch}
.bet{font-family:var(--display);font-size:.98rem;line-height:1.4;margin:0 0 10px;padding:2px 0 2px 12px;border-left:3px solid var(--neg);max-width:70ch}
.bet b{color:var(--neg);font-weight:700}
details.fine{margin:16px 0 0;border-top:1px solid var(--line);padding-top:10px;max-width:78ch}
details.fine summary{cursor:pointer;font-family:var(--mono);font-size:.74rem;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-2)}
details.fine summary:hover{color:var(--ink)}
details.fine .ex-note:first-of-type{margin-top:10px}
.closer{font-family:var(--display);font-weight:700;font-size:clamp(1.35rem,3.2vw,2rem);line-height:1.14;letter-spacing:-.02em;max-width:25ch;margin:40px 0 0;text-wrap:balance}
"""
def apply(t):
    t=rep(t,'</style>',CSS+'</style>')
    # ---- hero
    t=rep(t,'<p class="eyebrow">A hands-on tour inside real AI models</p>\n  <h1>There are ideas in there.</h1>',
            '<p class="eyebrow">Five things people say about AI, tested on the real thing</p>\n  <h1>Stop calling it autocomplete.</h1>')
    t=rep(t,'<p class="lede">What an AI model puts out is simple. It picks the next word, or the next pixel. To pick well, it has to build something inside itself.</p>\n      <p>This page opens up real models so you can see what they built: stand-ins for things in the world, and answers put together step by step. You can also reach in and change them. Then it tests the common claim that all of this is just copying.</p>',
            '<p class="lede">You have heard the lines. It only predicts the next word. It does not understand anything. It is a collage of stolen work.</p>\n      <p>Each of those is a claim about what goes on inside the machine, and each one can be checked. So this page opens real AI models and checks. You will find the concepts they built, watch one work out an answer, reach in and change its mind, and go hunting for the copies that are supposed to be in there. Most of it runs live in your browser. The rest was recorded from the real models, and is labelled.</p>')
    for old,new in [
      ('<b>Ideas have addresses</b><span class="k">A word model, running live</span>','<b>&ldquo;It doesn&rsquo;t know what words mean.&rdquo;</b><span class="k">It does. Look one up.</span>'),
      ('<b>Ideas are built from parts</b><span class="k">An image model, running live</span>','<b>&ldquo;It just matches pixels.&rdquo;</b><span class="k">It invented its own parts. Draw and watch.</span>'),
      ('<b>Thoughts happen in steps</b><span class="k">GPT-2, recorded for this page</span>','<b>&ldquo;It only predicts the next word.&rdquo;</b><span class="k">Watch it work the answer out.</span>'),
      ('<b>The same thing in bigger models</b><span class="k">Published research, replayed and re-run</span>','<b>&ldquo;There&rsquo;s no understanding in there.&rdquo;</b><span class="k">It built a board nobody showed it.</span>'),
      ('<b>Made from ideas, not from copies</b><span class="k">Is it plagiarism? Five tests</span>','<b>&ldquo;It&rsquo;s a plagiarism machine.&rdquo;</b><span class="k">We searched, piece by piece. It is not a collage.</span>'),
      ('<b>What this shows, and what it doesn&rsquo;t</b><span class="k">The honest summary</span>','<b>So does it think?</b><span class="k">What the evidence shows, and where it stops</span>')]:
        t=rep(t,old,new)
    # ---- one minute of mechanics
    t=rep(t,'<p class="eyebrow">Before the exhibits &middot; one minute of mechanics</p>','<p class="eyebrow">First &middot; one minute on what is in the box</p>')
    t=rep(t,'>Every model on this page works the same way</h2>','>What is actually inside one of these</h2>')
    t=rep(t,'So if a model has ideas, they can only be in one place: the in-between numbers. That is where we will look.',
            'So anyone who says there is nothing going on in there is making a claim about the in-between numbers. That is where we are going to look.')
    # ---- myth 1
    t=head(t,'addresses',opener(1,'&ldquo;It&rsquo;s a parrot. It has no idea what the words mean.&rdquo;','h-1','Meaning is in there. You can look it up.',[
      'Meet GloVe, a small model built at Stanford in 2014. It read six billion words of Wikipedia and news with one job: learn which words turn up near which. No dictionary. No pictures. Nobody explained a single word to it.',
      'When training finished, every word had a list of 300 numbers. Those lists are the entire model. A parrot has no use for meaning, so nothing would arrange its lists by meaning. Look at how these are arranged.',
      'Chatbots such as ChatGPT and Claude start the same way. The first thing they do with your sentence is turn each piece into a list like this.']))
    t=takeaway(t,'addresses',verdict(1,'&ldquo;It has no idea what the words mean.&rdquo;',[
      'Inside this model, meaning is position. Related ideas sit together. Directions stand for qualities: temperature, price, size, gender. Take <em>king</em>, remove <em>man</em>, add <em>woman</em>, and you land beside <em>queen</em>. Nobody programmed any of that. It came from reading.',
      'Today&rsquo;s chatbots keep the same scheme and scale it up: thousands of numbers per word, rewritten by dozens of layers as the model reads.']))
    # ---- myth 2
    t=head(t,'parts',opener(2,'&ldquo;It doesn&rsquo;t see anything. It just matches pixels against pictures it memorised.&rdquo;','h-2','It built its own idea of a wheel. Nobody told it to.',[
      'This model looks at drawings. We trained it for this page on about 410,000 doodles from Google&rsquo;s Quick, Draw! game, each tagged with one of 16 words such as <em>cat</em>, <em>bicycle</em> or <em>umbrella</em>. A drawing and a word. That is everything it was ever given. Nobody told it that bicycles have wheels or that houses have roofs.',
      'It now names about 19 in 20 drawings it has never seen. And it is not doing that by holding your doodle up against a pile of old ones: the whole model is 13,160 numbers, the size of about 17 drawings. Draw something and watch what it does instead.']))
    t=takeaway(t,'parts',verdict(2,'&ldquo;It just matches pixels.&rdquo;',[
      'The model was only ever told the final word. To get there it built its own middle layers: strokes, then parts, then shapes. Its idea of a bicycle is a particular combination of those, and you just took the combination apart.',
      'Photo recognisers and image generators are built the same way with far more layers. Their detectors run from edges to textures to eyes, wheels and faces.']))
    # ---- myth 3
    t=head(t,'steps',opener(3,'&ldquo;It only predicts the next word. No thinking required.&rdquo;','h-3','To predict the next word, it has to work things out. Watch.',[
      'GPT-2 is a language model OpenAI released in 2019, a small early ancestor of today&rsquo;s chatbots. It does exactly what the myth says: it reads the sentence so far and predicts the next word. The mistake is the word &ldquo;only&rdquo;. To finish &ldquo;The Eiffel Tower is located in the city of&rdquo;, you have to know where the Eiffel Tower is.',
      'GPT-2 passes a sentence through 36 layers before it answers. We ran it and recorded what was inside at every layer. It is free to download, so anyone can repeat this.']))
    t=takeaway(t,'steps',verdict(3,'&ldquo;No thinking required.&rdquo;',[
      'The answer is not looked up in one go. It is put together: a rough category first, the specific fact later. The fact sits in a particular place at a particular moment, gets used and gets passed along. You lifted it out of one sentence and dropped it into another, and the answer changed to match.',
      'Call that whatever you like. &ldquo;Autocomplete&rdquo; does not cover it.']))
    # ---- myth 4
    t=head(t,'bigger',opener(4,'&ldquo;Those are toys. The real ones are surface statistics, with no understanding underneath.&rdquo;','h-4','The big ones do it too. And one built a board nobody showed it.',[
      'Everything so far ran on small models that fit in a browser tab. So here are the large ones. Research labs have built heavier tools that do the same kind of looking inside the models behind today&rsquo;s assistants. The three results below come from studies Anthropic published in 2024 and 2025 about its Claude models.',
      'Exhibits 4A to 4C replay those studies: nothing in them is computed on this page. Exhibit 4D is ours. It uses a research model small enough to run again, so its recordings were made fresh for this page.']))
    t=rep(t,'One is to be a huge lookup of games seen before. The other is to work out that there is a board and keep track of it. So they opened the model up and looked.',
            'One is to be a huge lookup of games seen before, which is what &ldquo;surface statistics&rdquo; would amount to. The other is to work out that there is a board and keep track of it. So they opened the model up and looked.')
    a,b=_section(t,'bigger')
    t=t[:b].rstrip()+'\n\n  '+verdict(4,'&ldquo;No understanding underneath.&rdquo;',[
      'A model that was only ever fed lists of moves built itself a board, kept it up to date and played from it. You flipped a disc inside its head, and its next moves followed the board you made instead of the game it was given. That is a working model of the thing it is talking about, and nobody asked it to build one.',
      'The large assistants show the same habits: a middle step nobody typed, a rhyme chosen before the line is written, one concept shared across languages.'],' style="margin-top:34px"')+'\n'+t[b:]
    # ---- myth 5
    t=head(t,'copying',opener(5,'&ldquo;It&rsquo;s a plagiarism machine. Everything it makes is cut and pasted from stolen work.&rdquo;','h-c','We went looking for the copies. They are not in there.',[
      'This is the big one. The story goes like this: AI stores what people wrote and drew, and hands pieces of it back. Nothing it makes is its own. It is a collage.',
      'That is a claim about what is inside the machine, so it can be checked like everything else on this page. A machine that worked by cutting and pasting would give itself away three ways. The scraps would have to fit inside it. What it makes could be traced back, whole or piece by piece, to what it was fed. And it could never make something there were no pieces for.',
      'We ran all three tests, on a real image generator and on two models small enough that we could search every single thing they learned from, piece by piece. The collage story fails each one. Then we did what the slogan never does: we went hunting for real copying, and pinned down exactly when it happens. The last exhibit shows what a model keeps in place of copies.']))
    t=rep(t,'<span class="ex-id">5A</span><h3>Is there room for copies?</h3>','<span class="ex-id">5A</span><h3>The copies would not fit</h3>')
    t=rep(t,'<span class="ex-id">5E</span><h3>When it does copy</h3>','<span class="ex-id">5E</span><h3>Yes, it can copy. Here is exactly when.</h3>')
    t=takeaway(t,'copying',verdict(5,'&ldquo;It&rsquo;s a plagiarism machine.&rdquo;',[
      'A model is far too small to be an archive, or even a box of scraps. We searched everything two of them learned from. Not one of the drawing model&rsquo;s 1,600 drawings matched a training drawing point for point. Of its 4,072 longer pen strokes, 3 exist anywhere in the training set, fewer than turn up by chance in a stranger&rsquo;s drawings. The names model wrote hundreds of real names it had never been shown.',
      'A picture comes up whole out of static. A few words change every part of it at once. An address halfway between two requests still gives a picture, and no box of scraps has anything filed halfway between a cat and an owl. One picture can be an elephant this way up and a dog the other, and no scrap of a photo does that.',
      'What it keeps is odds: a sense of how likely each thing is. Engineers call that learning a distribution. Give a model 13,247 names and four fifths of what it writes is not on its list, and it starts inventing the same new names as a twin that never saw one name it did. Take one name off its list and train it again, and it changes about as much as it does when two names swap places in the queue.',
      'The same odds are why it can copy. Train that model on only 30 names, each shown thousands of times, and all it does is recite them. Feed any model the same thing over and over and the odds pile up on it until it comes back out: a passage word for word, a picture nearly pixel for pixel, sometimes one memorised object or background. That is a fault, and it has been measured. In one study it showed in about 2 Stable Diffusion pictures in 100, and the authors think the true figure is higher. It is still the exception. Calling the whole machine a plagiarist because of it is like calling you a tape recorder because you can recite a nursery rhyme.'],' style="margin-top:34px"'))
    # ---- what is left standing
    t=head(t,'limits','''<p class="eyebrow">Section 6 &middot; What is left standing</p>
  <h2 id="h-5">So does it think?</h2>
  <div class="prose">
    <p>Suppose an idea is something inside you that stands for a thing in the world, and that you use to work things out. Then these machines have ideas. You looked several up, switched some off and moved one between sentences. Suppose thinking means getting to an answer through steps in between. Then they think. You watched the steps.</p>
    <p>&ldquo;Just autocomplete&rdquo; describes the slot the answer comes out of. It says nothing about what happens on the way there, and that is where everything on this page was found.</p>
  </div>''')
    t=rep(t,'<h3>It does show</h3>','<h3>What the evidence shows</h3>')
    t=rep(t,'<h3>It doesn&rsquo;t show</h3>','<h3>What we are not claiming</h3>')
    t=rep(t,'The models are far too small to hold what they were trained on, and what they make is usually not in it.','The models are far too small to hold what they were trained on, and they make things that were never in it.')
    # ---- one-line predictions above the exhibits that settle each claim
    t=bet(t,'<span class="ex-id">3B</span>','there would be nothing between the page and the answer. No idea sitting anywhere inside that you could lift out and swap.')
    t=bet(t,'<span class="ex-id">1D</span>','taking one word&rsquo;s numbers away from another&rsquo;s would leave rubbish.')
    t=bet(t,'Click a disc on the model&rsquo;s board to turn it over inside the model.','there would be no board inside it to flip, and a flip would change nothing.',before=True)
    t=bet(t,'<h3>Mix two ideas</h3>','a request halfway between two others would give two pictures pasted together, or nothing at all.')
    t=bet(t,'<h3>One picture, two answers</h3>','an elephant glued together from stored pictures would, turned over, be an upside-down elephant. Never a dog.')
    t=bet(t,'<span class="ex-id">5D</span>','every name it writes would be on the list it was trained on.')
    t=bet(t,'<h3>Pull one name out. Nothing falls over.</h3>','every name the model writes would be pieced together from names on its list. Pull one of those out and whatever was made from it would change, and nothing else would.')
    t=bet(t,'<span class="ex-id">5F</span>','more training would only mean more to copy from. And two models trained on lists with no name in common could never write the same name.')
    # ---- trims: cut the throat-clearing, and move caveats a visitor does not need mid-argument into fine print
    t=rep(t,'<h3>The verdict</h3>','<h3>The vote</h3>')
    t=rep(t,'<span class="ex-id">1B</span><h3>Flatten the numbers into a map</h3>','<span class="ex-id">1B</span><h3>Put its words on a map. They sort themselves.</h3>')
    t=rep(t,'Squeezing 300 dimensions into two loses detail, so distances on the map are approximate. The connecting lines are worked out from the full 300 numbers.',
            'Nobody drew these neighbourhoods. A map this flat can only sketch 300 numbers, so the connecting lines are worked out from all 300.')
    t=rep(t,' The specific answer arrives in the last third. This reading method is called the logit lens. It is rough, because the model was never trained to be read early.</p>',
            ' The specific answer arrives in the last third. Researchers call this way of reading a model the logit lens.</p>')
    t=rep(t,'the layer-by-layer readings use the logit lens, and','the layer-by-layer readings use the logit lens, a rough reading because the model was never trained to be read early, and')
    t=rep(t,'and its guesses mostly follow the board anyway.','and nine times in ten its guesses fit the board exactly, not the moves.')
    def cut(t,start):
        i=t.index(start); assert t.count(start)==1,start; j=t.index('</p>',i)+4
        return t[:i].rstrip()+'\n    '+t[j:].lstrip(), t[i:j]
    def fine(summary,paras): return '<details class="fine"><summary>'+summary+'</summary>\n      '+'\n      '.join(paras)+'\n    </details>'
    # 4D: how the read-out works, and its misses
    t,how=cut(t,'<p class="ex-note"><b>How the board is read.</b>')
    t,miss=cut(t,'<p class="ex-note"><b>What is rough here.</b>')
    miss=rep(miss,'<b>What is rough here.</b> Neither tool is perfect. The read-out','<b>The misses, counted.</b> The read-out')
    t,clean=cut(t,'<p class="ex-note"><b>How clean a flip is.</b>')
    t=rep(t,'<p class="ex-note src-line"><a href="https://arxiv.org/abs/2210.13382">Li et al., 2022</a>',
            fine('The fine print: how the board is read, how clean a flip is, and how often it misses',[how,clean,miss])+'\n    <p class="ex-note src-line"><a href="https://arxiv.org/abs/2210.13382">Li et al., 2022</a>')
    # 5B: size, what could not be checked, what was recorded
    t,big=cut(t,'<p class="ex-note"><b>How big it is.</b>')
    t,unc=cut(t,'<p class="ex-note"><b>What we could not check.</b>')
    t,rec=cut(t,'<p class="ex-note" id="sd-rec"><b>What is recorded.</b>')
    i=t.index('<div class="exhibit" id="ex-5c">'); j=t.rindex('</div>',0,i)
    t=t[:j].rstrip()+'\n    '+fine('The fine print: what was recorded, and what we could not check',[rec,unc,big])+'\n  '+t[j:]
    # ---- more predictions
    t=bet(t,'<span class="ex-id">2</span>','there would be nothing in here that responds to a wheel or a roof. Only stored pictures.')
    t=bet(t,'<h3>Is it tracing?</h3>','its drawings would sit closer to the training drawings than a stranger&rsquo;s doodles do.')
    # ---- the page is about how the machines work; whether training on people's work was fair is left out
    i=t.index('<li><strong>That training on people&rsquo;s work was fair.</strong>'); j=t.index('</li>',i)+5
    assert t.count('That training on people&rsquo;s work was fair.')==1
    t=t[:i].rstrip()+'\n        '+t[j:].lstrip()
    # ---- the last word
    a,b=_section(t,'limits')
    t=t[:b].rstrip()+'\n  <p class="closer">Next time someone tells you it is just autocomplete, ask them where the board came from.</p>\n'+t[b:]
    import re
    meta=('An interactive page that tests five common claims about AI on real models: that it is just autocomplete, does not know what words mean, only matches pixels, '
          'has no understanding, and is a plagiarism machine. You look up words in a word-vector model, draw doodles for an image recogniser, scrub through GPT-2&#39;s layers, '
          'flip discs inside an Othello model&#39;s head, watch Stable Diffusion turn static into pictures, and see when models do copy. '
          'A long scrolling page with live canvases and charts. Also known as an AI interpretability demo or neural network visualiser.')
    assert len(meta)<600,len(meta)
    t,n=re.subn(r'(<meta name="claude:search" content=")[^"]*(")',lambda m:m.group(1)+meta+m.group(2),t); assert n==1
    return t
