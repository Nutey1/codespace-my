import os
import sys
import subprocess
from pathlib import Path

# Три ключа API для нейросетей
API_KEYS = {
    "GROQ_API_KEY": "gsk_ВАШ_КЛЮЧ_GROQ",
    "OPENROUTER_API_KEY": "sk-or-ВАШ_КЛЮЧ_OPENROUTER",
    "HUGGINGFACE_API_KEY": "hf_ВАШ_КЛЮЧ_HUGGINGFACE",
}

ENV_FILE = Path(__file__).parent / ".env"

def main():
    print("=== AI Runner: Настройка окружения ===")
    
    # Записываем ключи в .env файл
    with open(ENV_FILE, "w") as f:
        for key, value in API_KEYS.items():
            f.write(f"{key}={value}\n")
    print(f"Ключи записаны в {ENV_FILE}")
    
    # Устанавливаем зависимости для работы с нейросетями
    print("Устанавливаем зависимости для работы с нейросетями...")
    packages = ["openai", "requests", "python-dotenv"]
    subprocess.run([sys.executable, "-m", "pip", "install"] + packages, check=True)
    print("Зависимости установлены!")
    
    print("\nОкружение готово. Запустите свой скрипт с нейросетями.")
    print("Пример использования ключей:")
    print("  from dotenv import load_dotenv; load_dotenv()")
    print("  import os; print(os.getenv('GROQ_API_KEY'))")

if __name__ == "__main__":
    main()
