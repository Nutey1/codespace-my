from openai import OpenAI

client = OpenAI(base_url="http://localhost:4000/v1", api_key="sk-local-1234", timeout=90)

ROLES = {
    "planner":  "Ты планировщик. Разбей задачу на короткий пронумерованный план. Код не пиши.",
    "coder":    "Ты разработчик. Реализуй план. Верни только код и краткие пояснения.",
    "reviewer": "Ты строгий ревьюер. Найди баги и слабые места, предложи конкретные исправления.",
}

def ask(role, content):
    r = client.chat.completions.create(
        model=role,
        messages=[
            {"role": "system", "content": ROLES[role]},
            {"role": "user", "content": content},
        ],
    )
    return r.choices[0].message.content

task = input("Задача: ")
plan = ask("planner", task)
print("\n=== ПЛАН ===\n", plan)
code = ask("coder", f"Задача: {task}\n\nПлан:\n{plan}")
print("\n=== КОД ===\n", code)
review = ask("reviewer", f"Задача: {task}\n\nКод:\n{code}")
print("\n=== РЕВЬЮ ===\n", review)
