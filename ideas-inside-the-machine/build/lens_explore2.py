from lenslib import *
def lens(prompt):
    ids,res,logits=run(prompt); P=lens_probs(res[:,-1]); true=logits[-1].softmax(-1)
    assert (P[-1]-true).abs().max()<1e-4
    f=true.argmax().item()
    print('\n##',prompt,'|',[(tok.decode(i),round(p.item(),2)) for p,i in zip(*true.topk(5))])
    print('   '+' · '.join(f"{l}:{tok.decode(P[l].argmax().item()).strip()}({P[l,f]:.2f})" for l in range(0,37,2)))
for p in ["The Eiffel Tower is located in the city of","The Colosseum is located in the city of","The opposite of hot is","Water is made of hydrogen and","Michael Jordan plays the sport of","The first man to walk on the moon was Neil","The Eiffel Tower is located in the country of","Mount Fuji is located in the country of","The pyramids of Giza are located in the country of","The Colosseum is located in the country of","The Great Wall is located in the country of","The currency used in Japan is the","Romeo and","The Beatles were a famous rock","The largest planet in the solar system is","Paris is the capital of","Tokyo is the capital of","In the morning I like to drink a cup of","The cat sat on the","Two plus two equals","The sun rises in the east and sets in the","Bees make","A triangle has three","The Statue of Liberty is in New York, and the Eiffel Tower is in","Sushi is a traditional food from the country of","Shakespeare wrote Romeo and","The color of the sky on a clear day is","Albert Einstein developed the theory of"]:
    lens(p)
