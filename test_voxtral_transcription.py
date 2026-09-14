import base64
import requests
import json

audio_path = r"C:\Users\vishn\OneDrive\Personal\Doctors-app-main\Doctors-app-db\Doctors-app\debug_audio\recording_20260914_214239_normalized.wav"

with open(audio_path, "rb") as f:
    audio_base64 = base64.b64encode(f.read()).decode("utf-8")

payload = {
    "messages": [
        {
            "role": "user",
            "content": [
                {
                    "type": "text",
                    "text": "Transcribe the entire audio. Return only the complete doctor-patient conversation as plain text. Do not summarize."
                },
                {
                    "type": "input_audio",
                    "input_audio": {
                        "data": audio_base64,
                        "format": "wav"
                    }
                }
            ]
        }
    ],
    "max_tokens": 10000
}

response = requests.post(
    "http://127.0.0.1:8080/v1/chat/completions",
    json=payload,
    timeout=300
)

print("STATUS:", response.status_code)
print("RESPONSE:")
print(json.dumps(response.json(), indent=2))